/**
 * @file storeRoutes.js
 * @description Routes de gestion des boutiques.
 * @module Routes/Store
 */

const router = require('express').Router();

const ctrl = require('../controllers/storeController');

const {
    protect,
    requireRole
} = require('../middleware/authMiddleware');

router.use(protect);

// Consultation des boutiques
router.get(
    '/company/:companyId',
    requireRole('ADMIN', 'MANAGER', 'CASHIER'),
    ctrl.getByCompany
);

// Gestion des utilisateurs d'une boutique
router.get(
    '/:storeId/users',
    requireRole('ADMIN', 'MANAGER'),
    ctrl.listUsers
);

router.post(
    '/:storeId/users',
    requireRole('ADMIN', 'MANAGER'),
    ctrl.assignUser
);

// Activation et desactivation logique
router.patch(
    '/:storeId/deactivate',
    requireRole('ADMIN'),
    ctrl.deactivate
);

router.patch(
    '/:storeId/activate',
    requireRole('ADMIN'),
    ctrl.activate
);

// Consultation individuelle
router.get(
    '/:storeId',
    requireRole('ADMIN', 'MANAGER', 'CASHIER'),
    ctrl.getOne
);

// Creation
router.post(
    '/',
    requireRole('ADMIN'),
    ctrl.create
);

// Modification
router.put(
    '/:storeId',
    requireRole('ADMIN'),
    ctrl.update
);

module.exports = router;