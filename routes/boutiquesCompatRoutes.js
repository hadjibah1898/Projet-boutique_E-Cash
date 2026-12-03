/**
 * @file boutiquesCompatRoutes.js
 * @description Compatibilite avec le frontend historique.
 * @module Routes/BoutiquesCompat
 */

const router = require('express').Router();

const ctrl = require(
    '../controllers/boutiquesCompatController'
);

const {
    protect,
    requireRole
} = require('../middleware/authMiddleware');

router.use(protect);

// Ancienne route conservee pour compatibilite
router.post(
    '/sync-codes',
    requireRole('ADMIN'),
    ctrl.syncCodes
);

// Consultation
router.get(
    '/',
    requireRole('ADMIN', 'MANAGER', 'CASHIER'),
    ctrl.getAll
);

router.get(
    '/:id',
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
    '/:id',
    requireRole('ADMIN'),
    ctrl.update
);

// Desactivation logique uniquement
router.delete(
    '/:id',
    requireRole('ADMIN'),
    ctrl.remove
);

module.exports = router;