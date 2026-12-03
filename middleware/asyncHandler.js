
/**
 * @file asyncHandler.js
 * @description Gestion des erreurs synchrones et
 * asynchrones des contrôleurs et middlewares Express.
 *
 * Transmet les erreurs au middleware central
 * de gestion des erreurs.
 *
 * Compatible avec GestionsBoutiquesV3.
 *
 * @module Middleware/AsyncHandler
 */

'use strict';

/**
 * Encapsule un contrôleur ou un middleware.
 *
 * @param {Function} fn Fonction à exécuter.
 * @returns {Function} Middleware Express.
 */
const asyncHandler = (fn) => {

    // Vérification de la fonction fournie.
    if (typeof fn !== 'function') {
        throw new TypeError(
            'asyncHandler attend une fonction valide.'
        );
    }

    return (req, res, next) => {

        return Promise.resolve()

            // Exécution du contrôleur ou middleware.
            .then(() => fn(req, res, next))

            // Transmission des erreurs au
            // gestionnaire central Express.
            .catch(next);
    };
};

module.exports = asyncHandler;
