/**
 * @file refRoutes.js
 * @description Routes de consultation des référentiels.
 * @module Routes/Reference
 */

const express = require('express');

const ctrl = require('../controllers/refController');

const {
    protect
} = require('../middleware/authMiddleware');

const router = express.Router();

// Toutes les routes nécessitent une authentification.

router.use(protect);

// Liste des catégories.

router.get(
    '/',
    ctrl.listRefs
);

// Recherche d'une référence par son code.

router.get(
    '/:refKey/code/:code',
    ctrl.getByCode
);

// Liste des références d'une catégorie.

router.get(
    '/:refKey',
    ctrl.getAll
);

module.exports = router;