/**
 * @file refController.js
 * @description Consultation des référentiels SQL Server V3.
 * @module Controllers/Reference
 */

const RefDAL = require('../dal/refDAL');
const asyncHandler = require('../middleware/asyncHandler');

/**
 * Récupération de l'utilisateur authentifié.
 */
function getRequesterId(req) {

    const userId = req.user?.userId;

    if (!Number.isInteger(userId) || userId <= 0) {

        const error = new Error(
            'Contexte utilisateur invalide.'
        );

        error.status = 401;
        error.statusCode = 401;

        throw error;
    }

    return userId;
}

/**
 * GET /
 * Liste des catégories de références accessibles.
 */
exports.listRefs = asyncHandler(async (req, res) => {

    getRequesterId(req);

    const data = RefDAL.listRefs(
        req.user.roleCode
    );

    return res.status(200).json({
        success: true,
        data
    });
});

/**
 * GET /:refKey
 * Liste les références d'une catégorie.
 */
exports.getAll = asyncHandler(async (req, res) => {

    const requestedByUserId = getRequesterId(req);

    const data = await RefDAL.getAll(
        req.params.refKey,
        requestedByUserId
    );

    return res.status(200).json({
        success: true,
        data
    });
});

/**
 * GET /:refKey/code/:code
 * Recherche une référence par son code.
 */
exports.getByCode = asyncHandler(async (req, res) => {

    const requestedByUserId = getRequesterId(req);

    const data = await RefDAL.getByCode(
        req.params.refKey,
        req.params.code,
        requestedByUserId
    );

    if (!data) {
        return res.status(404).json({
            success: false,
            message: 'Code introuvable.'
        });
    }

    return res.status(200).json({
        success: true,
        data
    });
});