
/**
 * @file storeAccessDAL.js
 * @description Vérification des autorisations
 * d'accès aux boutiques.
 *
 * Base de données : GestionsBoutiquesV3.
 * Accès exclusif par procédures stockées.
 *
 * @module DAL/StoreAccess
 */

'use strict';

const { sql, poolPromise } = require('../config/db');

class StoreAccessDAL {

    /**
     * Vérifie un identifiant SQL.
     */
    static _requirePositiveInt(value, name) {

        if (
            value === null ||
            value === undefined ||
            value === '' ||
            typeof value === 'boolean'
        ) {
            throw new Error(
                `${name} est obligatoire.`
            );
        }

        const id = Number(value);

        if (
            !Number.isInteger(id) ||
            id <= 0 ||
            id > 2147483647
        ) {
            throw new Error(
                `${name} est invalide.`
            );
        }

        return id;
    }

    /**
     * Vérifie si un utilisateur est autorisé
     * à accéder à une boutique.
     */
    static async verifyAccess({
        userId,
        companyId,
        storeId
    } = {}) {

        const demandeurId =
            this._requirePositiveInt(
                userId,
                'utilisateurId'
            );

        const entrepriseId =
            this._requirePositiveInt(
                companyId,
                'entrepriseId'
            );

        const boutiqueId =
            this._requirePositiveInt(
                storeId,
                'boutiqueId'
            );

        const pool = await poolPromise;

        const result = await pool.request()

            .input(
                'demandeurId',
                sql.Int,
                demandeurId
            )

            .input(
                'entrepriseId',
                sql.Int,
                entrepriseId
            )

            .input(
                'boutiqueId',
                sql.Int,
                boutiqueId
            )

            .execute(
                'dbo.uspVerifierAccesBoutique'
            );

        const row = result.recordset?.[0];

        return (
            row?.btAutorise === true ||
            row?.btAutorise === 1
        );
    }
}

module.exports = StoreAccessDAL;
