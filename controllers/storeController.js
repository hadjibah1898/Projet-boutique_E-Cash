
/**
 * @file storeController.js
 * @description Gestion des boutiques et des affectations.
 * @database GestionsBoutiquesV3
 *
 * - Isolation stricte par entreprise.
 * - Nombre de boutiques illimité.
 * - Aucune suppression physique.
 * - Accès SQL exclusivement via les DAL.
 */

'use strict';

const StoreDAL = require('../dal/storeDAL');
const UserStoreDAL = require('../dal/userStoreDAL');
const StoreAccessDAL = require('../dal/storeAccessDAL');
const asyncHandler = require('../middleware/asyncHandler');

// =====================================================
// 1. FONCTIONS UTILITAIRES
// =====================================================

function createError(message, status = 400) {
    const error = new Error(message);

    error.status = status;
    error.statusCode = status;

    return error;
}

function requirePositiveInt(value, name) {
    const validType =
        typeof value === 'number' ||
        typeof value === 'string';

    if (
        !validType ||
        (
            typeof value === 'string' &&
            !/^\d+$/.test(value.trim())
        )
    ) {
        throw createError(
            `${name} doit être un entier positif.`,
            400
        );
    }

    const parsed = Number(value);

    if (
        !Number.isInteger(parsed) ||
        parsed <= 0 ||
        parsed > 2147483647
    ) {
        throw createError(
            `${name} est invalide.`,
            400
        );
    }

    return parsed;
}

function normalizeRole(roleCode) {
    const code = String(roleCode || '')
        .trim()
        .toUpperCase();

    return code === 'CAISSIER'
        ? 'CASHIER'
        : code;
}

function normalizeBoolean(value, fieldName) {
    if (
        value === true ||
        value === 1 ||
        value === '1' ||
        value === 'true'
    ) {
        return true;
    }

    if (
        value === false ||
        value === 0 ||
        value === '0' ||
        value === 'false'
    ) {
        return false;
    }

    throw createError(
        `${fieldName} doit être un booléen valide.`,
        400
    );
}

function parseStatusFilter(value, fieldName) {
    if (value === undefined) {
        return null;
    }

    return normalizeBoolean(value, fieldName);
}

function getBody(req) {
    const body = req.body ?? {};

    if (
        typeof body !== 'object' ||
        Array.isArray(body)
    ) {
        throw createError(
            'Le corps de la demande est invalide.',
            400
        );
    }

    return body;
}

function getUserId(req) {
    try {
        return requirePositiveInt(
            req.user?.userId,
            'userId'
        );
    } catch {
        throw createError(
            'Authentification obligatoire.',
            401
        );
    }
}

function getRole(req) {
    getUserId(req);

    return normalizeRole(
        req.user.roleCode
    );
}

function requireAllowedRole(req, ...roles) {
    const currentRole = getRole(req);

    const allowedRoles = roles.map(
        normalizeRole
    );

    if (!allowedRoles.includes(currentRole)) {
        throw createError(
            'Vous ne disposez pas des autorisations nécessaires.',
            403
        );
    }

    return currentRole;
}

// =====================================================
// 2. ISOLATION PAR ENTREPRISE
// =====================================================

function getCompanyContext(req) {
    const userId = getUserId(req);

    const roleCode = requireAllowedRole(
        req,
        'ADMIN',
        'MANAGER',
        'CASHIER'
    );

    let companyId;

    try {
        companyId = requirePositiveInt(
            req.user.companyId,
            'companyId'
        );
    } catch {
        throw createError(
            'Entreprise introuvable dans votre session.',
            403
        );
    }

    const sources = [
        req.body,
        req.query,
        req.params
    ];

    const fields = [
        'companyId',
        'entrepriseId'
    ];

    for (const source of sources) {
        if (!source) continue;

        for (const field of fields) {
            if (
                !Object.prototype.hasOwnProperty.call(
                    source,
                    field
                )
            ) {
                continue;
            }

            const requestedCompanyId =
                requirePositiveInt(
                    source[field],
                    field
                );

            if (requestedCompanyId !== companyId) {
                throw createError(
                    'Accès à une autre entreprise interdit.',
                    403
                );
            }
        }
    }

    return {
        userId,
        companyId,
        roleCode
    };
}

function getCurrentStoreId(req) {
    try {
        return requirePositiveInt(
            req.user?.storeId,
            'storeId'
        );
    } catch {
        throw createError(
            'Aucune boutique autorisée dans votre session.',
            403
        );
    }
}

function verifyEmployeeStore(req, context, storeId) {
    if (context.roleCode === 'ADMIN') {
        return;
    }

    const currentStoreId = getCurrentStoreId(req);

    if (currentStoreId !== storeId) {
        throw createError(
            'Vous ne pouvez accéder qu’à votre boutique.',
            403
        );
    }
}

async function verifyStoreAccess(req, storeId) {
    const context = getCompanyContext(req);

    const boutiqueId = requirePositiveInt(
        storeId,
        'storeId'
    );

    verifyEmployeeStore(
        req,
        context,
        boutiqueId
    );

    const authorized =
        await StoreAccessDAL.verifyAccess({
            userId: context.userId,
            companyId: context.companyId,
            storeId: boutiqueId
        });

    if (!authorized) {
        throw createError(
            'Boutique inaccessible ou non autorisée.',
            403
        );
    }

    return {
        ...context,
        storeId: boutiqueId
    };
}

// =====================================================
// 3. PREPARATION DES DONNEES
// =====================================================

function prepareStoreData(body, operation) {
    const allowedFields =
        operation === 'create'
            ? [
                'storeTypeCode',
                'vcStoreCode',
                'vcStoreName',
                'vcAddress'
            ]
            : [
                'vcStoreName',
                'vcAddress'
            ];

    if (
        operation === 'create' &&
        body.storeTypeId !== undefined &&
        body.storeTypeCode === undefined
    ) {
        throw createError(
            'Utilisez storeTypeCode au lieu de storeTypeId.',
            400
        );
    }

    const data = {};

    for (const field of allowedFields) {
        if (
            Object.prototype.hasOwnProperty.call(
                body,
                field
            )
        ) {
            data[field] = body[field];
        }
    }

    return data;
}

// =====================================================
// 4. CREER UNE BOUTIQUE
// =====================================================

exports.create = asyncHandler(
    async (req, res) => {
        requireAllowedRole(req, 'ADMIN');

        const {
            companyId,
            userId
        } = getCompanyContext(req);

        const body = getBody(req);

        const data = prepareStoreData(
            body,
            'create'
        );

        const store = await StoreDAL.create(
            {
                ...data,
                companyId,
                createdByUserId: userId
            },
            userId
        );

        return res.status(201).json({
            success: true,
            data: store
        });
    }
);

// =====================================================
// 5. LISTER LES BOUTIQUES
// =====================================================

exports.getByCompany = asyncHandler(
    async (req, res) => {
        const context = getCompanyContext(req);

        const {
            userId,
            companyId,
            roleCode
        } = context;

        const btEnabled = parseStatusFilter(
            req.query?.btEnabled,
            'btEnabled'
        );

        // ADMIN : toutes les boutiques de son entreprise.

        if (roleCode === 'ADMIN') {
            const stores =
                await StoreDAL.listByStatus(
                    companyId,
                    btEnabled,
                    userId
                );

            return res.status(200).json({
                success: true,
                data: stores || []
            });
        }

        // MANAGER / CASHIER :
        // uniquement leur boutique active.

        if (btEnabled === false) {
            return res.status(200).json({
                success: true,
                data: []
            });
        }

        const storeId = getCurrentStoreId(req);

        const store = await StoreDAL.findById(
            storeId,
            companyId,
            userId
        );

        return res.status(200).json({
            success: true,
            data: store && store.btEnabled
                ? [store]
                : []
        });
    }
);

// =====================================================
// 6. CONSULTER UNE BOUTIQUE
// =====================================================

exports.getOne = asyncHandler(
    async (req, res) => {
        const context = getCompanyContext(req);

        const {
            companyId,
            userId,
            roleCode
        } = context;

        const storeId = requirePositiveInt(
            req.params.storeId,
            'storeId'
        );

        verifyEmployeeStore(
            req,
            context,
            storeId
        );

        const store = await StoreDAL.findById(
            storeId,
            companyId,
            userId
        );

        if (
            !store ||
            (
                roleCode !== 'ADMIN' &&
                !store.btEnabled
            )
        ) {
            throw createError(
                'Boutique introuvable.',
                404
            );
        }

        return res.status(200).json({
            success: true,
            data: store
        });
    }
);

// =====================================================
// 7. MODIFIER LE STATUT
// =====================================================

async function changeStoreStatus(
    req,
    res,
    isActive
) {
    requireAllowedRole(req, 'ADMIN');

    const {
        companyId,
        userId
    } = getCompanyContext(req);

    const storeId = requirePositiveInt(
        req.params.storeId,
        'storeId'
    );

    const result = await StoreDAL.setActive(
        storeId,
        isActive,
        companyId,
        userId
    );

    const store = await StoreDAL.findById(
        storeId,
        companyId,
        userId
    );

    return res.status(200).json({
        success: true,
        message: result.message,
        btModified: result.btModified,
        data: store
    });
}

// =====================================================
// 8. MODIFIER UNE BOUTIQUE
// =====================================================

exports.update = asyncHandler(
    async (req, res) => {
        requireAllowedRole(req, 'ADMIN');

        const {
            companyId,
            userId
        } = getCompanyContext(req);

        const storeId = requirePositiveInt(
            req.params.storeId,
            'storeId'
        );

        const body = getBody(req);

        const data = prepareStoreData(
            body,
            'update'
        );

        const hasStatus =
            Object.prototype.hasOwnProperty.call(
                body,
                'btEnabled'
            );

        // Le statut doit être modifié séparément.

        if (hasStatus) {
            if (Object.keys(data).length > 0) {
                throw createError(
                    'Modifiez les informations et le statut séparément.',
                    400
                );
            }

            const isActive = normalizeBoolean(
                body.btEnabled,
                'btEnabled'
            );

            return changeStoreStatus(
                req,
                res,
                isActive
            );
        }

        if (Object.keys(data).length === 0) {
            throw createError(
                'Aucune donnée valide à modifier.',
                400
            );
        }

        const store = await StoreDAL.update(
            storeId,
            data,
            companyId,
            userId
        );

        return res.status(200).json({
            success: true,
            data: store
        });
    }
);

// =====================================================
// 9. DESACTIVER UNE BOUTIQUE
// =====================================================

exports.deactivate = asyncHandler(
    async (req, res) => {
        return changeStoreStatus(
            req,
            res,
            false
        );
    }
);

// =====================================================
// 10. REACTIVER UNE BOUTIQUE
// =====================================================

exports.activate = asyncHandler(
    async (req, res) => {
        return changeStoreStatus(
            req,
            res,
            true
        );
    }
);

// =====================================================
// 11. COMPATIBILITE DELETE
// AUCUNE SUPPRESSION PHYSIQUE
// =====================================================

exports.remove = asyncHandler(
    async (req, res) => {
        return changeStoreStatus(
            req,
            res,
            false
        );
    }
);

// =====================================================
// 12. LISTER LES UTILISATEURS D'UNE BOUTIQUE
// =====================================================

exports.listUsers = asyncHandler(
    async (req, res) => {
        requireAllowedRole(
            req,
            'ADMIN',
            'MANAGER'
        );

        const {
            userId,
            storeId
        } = await verifyStoreAccess(
            req,
            req.params.storeId
        );

        const btIsActive = parseStatusFilter(
            req.query?.btIsActive,
            'btIsActive'
        );

        const users = await UserStoreDAL.listUsers(
            storeId,
            userId,
            btIsActive
        );

        return res.status(200).json({
            success: true,
            data: users
        });
    }
);

// =====================================================
// 13. AFFECTER UN UTILISATEUR A UNE BOUTIQUE
// =====================================================

exports.assignUser = asyncHandler(
    async (req, res) => {
        requireAllowedRole(
            req,
            'ADMIN',
            'MANAGER'
        );

        const {
            userId: assignedByUserId,
            storeId
        } = await verifyStoreAccess(
            req,
            req.params.storeId
        );

        const userId = requirePositiveInt(
            req.body?.userId,
            'userId'
        );

        if (userId === assignedByUserId) {
            throw createError(
                'Vous ne pouvez pas modifier votre propre affectation.',
                403
            );
        }

        const data = await UserStoreDAL.assign({
            storeId,
            userId,
            assignedByUserId
        });

        const isNewAssignment =
            data.btNouvelleAffectation === true ||
            data.btNouvelleAffectation === 1;

        return res.status(
            isNewAssignment ? 201 : 200
        ).json({
            success: true,
            message:
                data.vcMessage ||
                'Affectation effectuée avec succès.',
            data
        });
    }
);
