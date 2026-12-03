
/**
 * @file dashboardController.js
 * @description Statistiques du tableau de bord.
 * @module Controllers/Dashboard
 */

const DashboardDAL = require('../dal/dashboardDAL');
const StoreDAL = require('../dal/storeDAL');
const asyncHandler = require('../middleware/asyncHandler');

// =====================================================
// 1. OUTILS INTERNES
// =====================================================

function createError(message, status = 400) {
    const error = new Error(message);
    error.status = status;
    error.statusCode = status;
    return error;
}

function requirePositiveInt(value, name) {
    if (
        (typeof value !== 'number' &&
         typeof value !== 'string') ||
        (typeof value === 'string' &&
         !/^\d+$/.test(value.trim()))
    ) {
        throw createError(`${name} est invalide.`);
    }

    const parsed = Number(value);

    if (
        !Number.isInteger(parsed) ||
        parsed <= 0 ||
        parsed > 2147483647
    ) {
        throw createError(`${name} est invalide.`);
    }

    return parsed;
}

function normalizeRole(value) {
    const role = String(value || '').toUpperCase();

    return role === 'CAISSIER'
        ? 'CASHIER'
        : role;
}

function getRequestedStoreId(req) {
    let storeId = null;

    for (const field of ['storeId', 'boutique']) {
        const value = req.query[field];

        if (value === undefined) continue;

        const parsed = requirePositiveInt(
            value,
            field
        );

        if (
            storeId !== null &&
            storeId !== parsed
        ) {
            throw createError(
                'Les identifiants de boutique sont contradictoires.'
            );
        }

        storeId = parsed;
    }

    return storeId;
}

// =====================================================
// 2. DASHBOARD ENTREPRISE
// =====================================================

exports.getStats = asyncHandler(async (req, res) => {
    const roleCode = normalizeRole(
        req.user?.roleCode
    );

    if (
        !['ADMIN', 'MANAGER', 'CASHIER']
            .includes(roleCode)
    ) {
        throw createError(
            'Accès interdit au tableau de bord entreprise.',
            403
        );
    }

    const userId = requirePositiveInt(
        req.user.userId,
        'userId'
    );

    const companyId = Number(req.user.companyId);

    if (
        !Number.isInteger(companyId) ||
        companyId <= 0 ||
        companyId > 2147483647
    ) {
        throw createError(
            'Aucune entreprise associée à votre compte.',
            403
        );
    }

    // Verification des filtres entreprise.

    for (const field of [
        'companyId',
        'entrepriseId'
    ]) {
        if (req.query[field] === undefined) {
            continue;
        }

        const requestedCompanyId =
            requirePositiveInt(
                req.query[field],
                field
            );

        if (requestedCompanyId !== companyId) {
            throw createError(
                'Accès à une autre entreprise interdit.',
                403
            );
        }
    }

    let storeId = getRequestedStoreId(req);

    // GERANT ET CAISSIER :
    // consultation limitee a leur boutique.

    if (
        roleCode === 'MANAGER' ||
        roleCode === 'CASHIER'
    ) {
        const assignedStoreId = Number(
            req.user.storeId
        );

        if (
            !Number.isInteger(assignedStoreId) ||
            assignedStoreId <= 0 ||
            assignedStoreId > 2147483647
        ) {
            throw createError(
                'Aucune boutique associée à votre compte.',
                403
            );
        }

        if (
            storeId !== null &&
            storeId !== assignedStoreId
        ) {
            throw createError(
                'Accès à une autre boutique interdit.',
                403
            );
        }

        storeId = assignedStoreId;
    }

    // Verification de l'appartenance de la boutique
    // via les nouvelles procedures V3.

    if (storeId !== null) {
        const store = await StoreDAL.findById(
            storeId,
            companyId,
            userId
        );

        if (!store) {
            throw createError(
                'Boutique introuvable ou inaccessible.',
                404
            );
        }

        if (
            roleCode !== 'ADMIN' &&
            !store.btEnabled
        ) {
            throw createError(
                'Cette boutique est désactivée.',
                403
            );
        }
    }

    // Ancienne signature DashboardDAL conservee
    // jusqu'a la migration de ce module.

    const stats = await DashboardDAL.getStats(
        companyId,
        storeId,
        req.query.range
    );

    return res.json({
        success: true,
        data: stats
    });
});

// =====================================================
// 3. DASHBOARD SUPER ADMIN
// =====================================================

exports.getSuperAdminStats = asyncHandler(async (req, res) => {
    const roleCode = normalizeRole(
        req.user?.roleCode
    );

    if (roleCode !== 'SUPER_ADMIN') {
        throw createError(
            'Accès réservé au Super Administrateur.',
            403
        );
    }

    // Contrat historique conserve provisoirement.
    // Le DAL devra etre audite pour garantir que
    // seules les statistiques plateforme sont exposees.

    const stats = await DashboardDAL.getStats(
        null,
        null,
        req.query.range
    );

    return res.json({
        success: true,
        data: stats
    });
});
