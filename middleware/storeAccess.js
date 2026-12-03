
/**
 * @file storeAccess.js
 * @description Contrôle des accès aux boutiques
 * et aux sessions de caisse.
 *
 * Base de données : GestionsBoutiquesV3.
 *
 * Accès exclusif aux procédures stockées
 * à travers les DAL.
 *
 * @module Middleware/StoreAccess
 */

'use strict';

const StoreAccessDAL = require('../dal/storeAccessDAL');

const asyncHandler = require('./asyncHandler');

/* =====================================================
   FONCTIONS UTILITAIRES
   ===================================================== */

/**
 * Retourne une réponse d'erreur.
 */
function sendError(res, status, message) {

    return res.status(status).json({
        success: false,
        message
    });
}

/**
 * Convertit une valeur en identifiant SQL valide.
 */
function parseId(value) {

    if (
        typeof value !== 'number' &&
        typeof value !== 'string'
    ) {
        return null;
    }

    if (
        typeof value === 'string' &&
        !/^[0-9]+$/.test(value.trim())
    ) {
        return null;
    }

    const id = Number(value);

    if (
        !Number.isInteger(id) ||
        id <= 0 ||
        id > 2147483647
    ) {
        return null;
    }

    return id;
}

/**
 * Normalise les codes de rôle.
 */
function normalizeRole(value) {

    const role = String(value || '')
        .trim()
        .toUpperCase();

    return role === 'CAISSIER'
        ? 'CASHIER'
        : role;
}

/**
 * Extrait et vérifie les identifiants transmis
 * dans params, query et body.
 *
 * Refuse les identifiants invalides ainsi que
 * les valeurs contradictoires.
 */
function extractIdentifier(req, fieldNames) {

    const values = [];

    const sources = [
        req.params,
        req.query,
        req.body
    ];

    for (const source of sources) {

        if (!source) {
            continue;
        }

        for (const field of fieldNames) {

            if (
                Object.prototype.hasOwnProperty.call(
                    source,
                    field
                )
            ) {

                const id = parseId(source[field]);

                if (!id) {
                    return {
                        valid: false,
                        present: true,
                        id: null
                    };
                }

                values.push(id);
            }
        }
    }

    if (values.length === 0) {

        return {
            valid: true,
            present: false,
            id: null
        };
    }

    const uniqueIds = [...new Set(values)];

    if (uniqueIds.length !== 1) {

        return {
            valid: false,
            present: true,
            id: null
        };
    }

    return {
        valid: true,
        present: true,
        id: uniqueIds[0]
    };
}

/* =====================================================
   1. VERIFICATION DE L'ACCES A UNE BOUTIQUE
   ===================================================== */

const requireStoreAccess = asyncHandler(
    async (req, res, next) => {

        /* =========================================
           ETAPE 1 : AUTHENTIFICATION
           ========================================= */

        const userId = parseId(
            req.user?.userId
        );

        if (!userId) {

            return sendError(
                res,
                401,
                'Authentification obligatoire.'
            );
        }

        const roleCode = normalizeRole(
            req.user.roleCode
        );

        /* =========================================
           ETAPE 2 : VERIFICATION DU ROLE
           ========================================= */

        // Le SUPER_ADMIN administre la plateforme.
        // Il ne possède pas automatiquement
        // les droits métier d'une entreprise.

        if (roleCode === 'SUPER_ADMIN') {

            return sendError(
                res,
                403,
                'Cette opération est réservée aux utilisateurs habilités d’une entreprise.'
            );
        }

        if (
            !['ADMIN', 'MANAGER', 'CASHIER']
                .includes(roleCode)
        ) {

            return sendError(
                res,
                403,
                'Rôle non autorisé.'
            );
        }

        /* =========================================
           ETAPE 3 : CONTEXTE ENTREPRISE
           ========================================= */

        const companyId = parseId(
            req.user.companyId
        );

        if (!companyId) {

            return sendError(
                res,
                403,
                'Aucune entreprise autorisée.'
            );
        }

        /* =========================================
           ETAPE 4 : IDENTIFIANT ENTREPRISE
           ========================================= */

        const requestedCompany = extractIdentifier(
            req,
            ['companyId', 'entrepriseId']
        );

        if (!requestedCompany.valid) {

            return sendError(
                res,
                400,
                'Identifiants entreprise invalides ou contradictoires.'
            );
        }

        if (
            requestedCompany.present &&
            requestedCompany.id !== companyId
        ) {

            return sendError(
                res,
                403,
                'Accès à cette entreprise interdit.'
            );
        }

        /* =========================================
           ETAPE 5 : IDENTIFIANT BOUTIQUE
           ========================================= */

        const requestedStore = extractIdentifier(
            req,
            ['storeId', 'boutiqueId']
        );

        if (!requestedStore.valid) {

            return sendError(
                res,
                400,
                'Identifiants boutique invalides ou contradictoires.'
            );
        }

        // Si aucune boutique n'est explicitement
        // fournie, utiliser la boutique de connexion.

        const storeId = requestedStore.present
            ? requestedStore.id
            : parseId(req.user.storeId);

        if (!storeId) {

            return sendError(
                res,
                400,
                'Une boutique doit être sélectionnée.'
            );
        }

        /* =========================================
           ETAPE 6 : CONTROLE DU CAISSIER
           ========================================= */

        // Un caissier travaille uniquement dans
        // la boutique de sa session de connexion.

        if (roleCode === 'CASHIER') {

            const currentStoreId = parseId(
                req.user.storeId
            );

            if (
                !currentStoreId ||
                currentStoreId !== storeId
            ) {

                return sendError(
                    res,
                    403,
                    'Vous ne pouvez pas accéder à cette boutique.'
                );
            }
        }

        /* =========================================
           ETAPE 7 : CONTROLE DU MANAGER
           ========================================= */

        if (roleCode === 'MANAGER') {

            const authorizedStores =
                Array.isArray(req.user.stores)

                    ? req.user.stores
                        .map(parseId)
                        .filter(id => id !== null)

                    : [];

            if (
                !authorizedStores.includes(storeId)
            ) {

                return sendError(
                    res,
                    403,
                    'Cette boutique ne vous est pas affectée.'
                );
            }
        }

        /* =========================================
           ETAPE 8 : VERIFICATION SQL SERVER
           ========================================= */

        // SQL Server vérifie :
        //
        // - L'utilisateur actif.
        // - L'entreprise active.
        // - La boutique active.
        // - Le rôle actif.
        // - L'appartenance à l'entreprise.
        // - Les affectations nécessaires.

        const authorized =
            await StoreAccessDAL.verifyAccess({

                userId,

                companyId,

                storeId
            });

        if (!authorized) {

            return sendError(
                res,
                403,
                'Boutique non autorisée pour cet utilisateur.'
            );
        }

        /* =========================================
           ETAPE 9 : CONTEXTE BOUTIQUE VERIFIE
           ========================================= */

        req.storeAccess = Object.freeze({

            userId,

            companyId,

            storeId,

            roleCode
        });

        return next();
    }
);

/* =====================================================
   2. VERIFICATION DE LA SESSION DE CAISSE
   ===================================================== */

/**
 * Cette fonction reste temporairement indisponible.
 *
 * CashSessionDAL utilise encore les anciennes
 * procédures de gestion des sessions.
 *
 * Aucun accès non vérifié n'est autorisé.
 *
 * Cette fonction sera réactivée pendant
 * la migration du module caisse.
 */

const requireOwnCashSession = asyncHandler(
    async (req, res, next) => {

        const userId = parseId(
            req.user?.userId
        );

        if (!userId) {

            return sendError(
                res,
                401,
                'Authentification obligatoire.'
            );
        }

        return sendError(
            res,
            501,
            'Le contrôle des sessions de caisse est en cours de migration.'
        );
    }
);

/* =====================================================
   EXPORTATION DES MIDDLEWARES
   ===================================================== */

module.exports = {

    requireStoreAccess,

    requireOwnCashSession
};
