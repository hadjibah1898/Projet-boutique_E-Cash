/**
 * @file refDAL.js
 * @description Accès aux référentiels SQL Server V3.
 * Accès exclusif via procédures stockées.
 * @module DAL/Reference
 */

const { sql, poolPromise } = require('../config/db');

const REF_KEYS = Object.freeze([
    'role',
    'permission',
    'customerType',
    'storeType',
    'paymentMethod',
    'paymentStatus',
    'saleStatus',
    'discountType',
    'stockMovementType',
    'transferStatus',
    'adjustmentReason',
    'adjustmentStatus',
    'cashReportStatus',
    'purchaseStatus',
    'inventoryStatus',
    'registrationRequestStatus',
    'unitOfMeasure',
    'treasuryAccountType',
    'treasuryMovementType',
    'notificationType',
    'notificationPriority',
    'expenseStatus'
]);

const REF_KEY_MAP = new Map(
    REF_KEYS.map(key => [key.toLowerCase(), key])
);

const REFERENCES_WITHOUT_CODE = new Set([
    'unitOfMeasure',
    'stockMovementType'
]);

const RESTRICTED_REFERENCES = new Set([
    'role',
    'permission'
]);

const SQL_ERROR_STATUS = Object.freeze({
    51400: 400,
    51401: 400,
    51402: 401,
    51403: 409,
    51404: 403,
    51405: 403,
    51406: 403,
    51407: 400,
    51408: 400,
    51409: 400,
    51410: 409,
    51411: 400
});

class RefDAL {

    /**
     * Création d'une erreur applicative.
     */
    static _createError(message, statusCode = 400) {
        const error = new Error(message);

        error.status = statusCode;
        error.statusCode = statusCode;

        return error;
    }

    /**
     * Conversion des erreurs SQL en erreurs applicatives.
     */
    static _mapSqlError(err) {
        const sqlNumber = err?.number;

        if (
            Object.prototype.hasOwnProperty.call(
                SQL_ERROR_STATUS,
                sqlNumber
            )
        ) {
            const error = this._createError(
                err.message,
                SQL_ERROR_STATUS[sqlNumber]
            );

            error.sqlNumber = sqlNumber;

            return error;
        }

        return err;
    }

    /**
     * Validation de l'identifiant utilisateur.
     */
    static _requireUserId(userId) {

        const validType =
            typeof userId === 'number' ||
            (
                typeof userId === 'string' &&
                /^\d+$/.test(userId)
            );

        if (!validType) {
            throw this._createError(
                'Identifiant utilisateur invalide.'
            );
        }

        const id = Number(userId);

        if (
            !Number.isSafeInteger(id) ||
            id <= 0 ||
            id > 2147483647
        ) {
            throw this._createError(
                'Identifiant utilisateur invalide.'
            );
        }

        return id;
    }

    /**
     * Validation et normalisation d'une catégorie.
     */
    static _normalizeRefKey(refKey) {

        if (
            typeof refKey !== 'string' ||
            !refKey.trim() ||
            refKey.trim().length > 50
        ) {
            throw this._createError(
                'La catégorie de référence est obligatoire.'
            );
        }

        const normalizedKey = REF_KEY_MAP.get(
            refKey.trim().toLowerCase()
        );

        if (!normalizedKey) {
            throw this._createError(
                `Référence inconnue : ${refKey}.`
            );
        }

        return normalizedKey;
    }

    /**
     * Validation d'un code de référence.
     */
    static _normalizeCode(vcCode) {

        if (typeof vcCode !== 'string') {
            throw this._createError(
                'Le code de référence doit être une chaîne.'
            );
        }

        const code = vcCode.trim();

        if (!code) {
            throw this._createError(
                'Le code de référence est obligatoire.'
            );
        }

        if (code.length > 100) {
            throw this._createError(
                'Le code de référence est trop long.'
            );
        }

        return code;
    }

    /**
     * Liste des catégories accessibles.
     *
     * Ce filtrage sert à la présentation du catalogue.
     * Les autorisations réelles restent contrôlées
     * par les procédures stockées.
     */
    static listRefs(roleCode) {

        const role = String(roleCode || '')
            .trim()
            .toUpperCase();

        if (
            role === 'SUPER_ADMIN' ||
            role === 'ADMIN'
        ) {
            return [...REF_KEYS];
        }

        if (
            role === 'MANAGER' ||
            role === 'CAISSIER' ||
            role === 'CASHIER'
        ) {
            return REF_KEYS.filter(
                key => !RESTRICTED_REFERENCES.has(key)
            );
        }

        throw this._createError(
            'Rôle utilisateur non autorisé.',
            403
        );
    }

    /**
     * Liste les références actives d'une catégorie.
     *
     * @param {string} refKey
     * @param {number} requestedByUserId
     * @returns {Promise<Array>}
     */
    static async getAll(
        refKey,
        requestedByUserId
    ) {

        const reference = this._normalizeRefKey(refKey);

        const demandeurId = this._requireUserId(
            requestedByUserId
        );

        try {

            const pool = await poolPromise;

            const result = await pool.request()

                .input(
                    'demandeurId',
                    sql.Int,
                    demandeurId
                )

                .input(
                    'vcReference',
                    sql.VarChar(50),
                    reference
                )

                .execute(
                    'dbo.uspListerReferences'
                );

            return result.recordset || [];

        } catch (err) {
            throw this._mapSqlError(err);
        }
    }

    /**
     * Recherche une référence active par son code.
     *
     * @param {string} refKey
     * @param {string} vcCode
     * @param {number} requestedByUserId
     * @returns {Promise<Object|null>}
     */
    static async getByCode(
        refKey,
        vcCode,
        requestedByUserId
    ) {

        const reference = this._normalizeRefKey(refKey);

        const demandeurId = this._requireUserId(
            requestedByUserId
        );

        const code = this._normalizeCode(vcCode);

        if (REFERENCES_WITHOUT_CODE.has(reference)) {
            throw this._createError(
                `La référence ${reference} ne possède pas de code.`
            );
        }

        try {

            const pool = await poolPromise;

            const result = await pool.request()

                .input(
                    'demandeurId',
                    sql.Int,
                    demandeurId
                )

                .input(
                    'vcReference',
                    sql.VarChar(50),
                    reference
                )

                .input(
                    'vcCode',
                    sql.NVarChar(100),
                    code
                )

                .execute(
                    'dbo.uspObtenirReferenceParCode'
                );

            const rows = result.recordset || [];

            // Protection supplémentaire contre
            // les résultats ambigus.

            if (rows.length > 1) {
                throw this._createError(
                    'Plusieurs références correspondent à ce code.',
                    409
                );
            }

            return rows[0] || null;

        } catch (err) {
            throw this._mapSqlError(err);
        }
    }
}

module.exports = RefDAL;