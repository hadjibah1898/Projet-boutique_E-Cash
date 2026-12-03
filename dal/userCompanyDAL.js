/**
 * @file userCompanyDAL.js
 *
 * @description Gestion des affectations des utilisateurs
 * aux entreprises dans GestionsBoutiquesV3.
 *
 * REGLES METIER :
 *
 * - Un utilisateur ordinaire appartient a une seule entreprise.
 * - Une entreprise possede un seul ADMIN.
 * - Le SUPER_ADMIN dispose d'un role global.
 * - Aucun rattachement public a une entreprise existante.
 * - Les affectations sont realisees par les procedures
 *   specialisees de creation des comptes.
 *
 * PROCEDURES UTILISEES :
 *
 * - uspObtenirRolesUtilisateurEntreprise
 * - uspListerUtilisateursParEntreprise (via UserDAL)
 *
 * PROCEDURES SPECIALISEES POUR LES AFFECTATIONS :
 *
 * - uspTraiterInscriptionAdministrateur
 * - uspCreerGerant
 * - uspCreerCaissier
 *
 * Aucun SQL inline.
 * Aucun acces direct aux tables.
 *
 * @module DAL/UserCompany
 */

"use strict";

const { sql, poolPromise } = require("../config/db");
const UserDAL = require("./userDAL");

class UserCompanyDAL {

  /* =====================================================
     1. VALIDATION DES IDENTIFIANTS
     ===================================================== */

  static _requirePositiveInt(value, name) {

    if (
      value === null ||
      value === undefined ||
      (
        typeof value !== "number" &&
        typeof value !== "string"
      )
    ) {
      const error = new Error(
        `${name} est obligatoire.`
      );

      error.status = 400;

      throw error;
    }

    if (
      typeof value === "string" &&
      !/^\d+$/.test(value.trim())
    ) {
      const error = new Error(
        `${name} doit être un entier positif.`
      );

      error.status = 400;

      throw error;
    }

    const id = Number(value);

    if (
      !Number.isInteger(id) ||
      id <= 0 ||
      id > 2147483647
    ) {
      const error = new Error(
        `${name} doit être un entier positif valide.`
      );

      error.status = 400;

      throw error;
    }

    return id;
  }

  /* =====================================================
     2. NORMALISATION DES ROLES

     SQL Server : CAISSIER
     Frontend actuel : CASHIER
     ===================================================== */

  static _normalizeRole(value) {

    const role = String(value || "")
      .trim()
      .toUpperCase();

    return role === "CAISSIER"
      ? "CASHIER"
      : role;
  }

  /* =====================================================
     3. GESTION DES OPERATIONS NON DISPONIBLES
     ===================================================== */

  static _operationUnavailable(message) {

    const error = new Error(message);

    error.status = 501;

    error.code = "OPERATION_NOT_AVAILABLE";

    return error;
  }

  /* =====================================================
     3.1. MAPPING DES ERREURS SQL

     Procedure :
     uspObtenirRolesUtilisateurEntreprise
     ===================================================== */

  static _mapSqlError(err) {

    const sqlNumber = Number(
      err?.sqlNumber ??
      err?.number ??
      err?.originalError?.info?.number
    );

    if (
      !Number.isInteger(sqlNumber) ||
      sqlNumber < 51600 ||
      sqlNumber > 51607
    ) {
      return err;
    }

    const error = new Error(err.message);

    error.sqlNumber = sqlNumber;

    switch (sqlNumber) {

      // Parametres invalides.
      case 51600:
      case 51601:
      case 51602:

        error.status = 400;
        break;

      // Demandeur inactif ou inexistant.
      case 51603:

        error.status = 403;
        break;

      // SUPER_ADMIN non autorise.
      case 51604:

        error.status = 403;
        break;

      // Affectations incoherentes.
      case 51605:

        error.status = 409;
        break;

      // Acces entreprise interdit.
      case 51606:

      // Consultation non autorisee.
      case 51607:

        error.status = 403;
        break;
    }

    return error;
  }

  /* =====================================================
     4. AFFECTATION GENERIQUE A UNE ENTREPRISE

     Cette methode est conservee pour la compatibilite
     avec les anciens appels du backend.

     Elle ne doit plus permettre une affectation libre.

     Les affectations sont realisees par :

     - uspTraiterInscriptionAdministrateur
     - uspCreerGerant
     - uspCreerCaissier
     ===================================================== */

  static async assign(data = {}) {

    throw UserCompanyDAL._operationUnavailable(
      "L'affectation directe à une entreprise n'est pas autorisée. " +
      "Utilisez le parcours de création de compte correspondant."
    );
  }

  /* =====================================================
     5. ROLES ACTIFS D'UN UTILISATEUR

     VERSION OPTIMISEE

     Ancienne architecture :
     Jusqu'a 5 appels SQL.

     Nouvelle architecture :
     Un seul appel SQL.

     Procedure :
     uspObtenirRolesUtilisateurEntreprise

     Les autorisations et les regles metier
     sont controlees par SQL Server.
     ===================================================== */

  static async getRoles(
    userId,
    companyId,
    requestedByUserId = null
  ) {

    const utilisateurId =
      UserCompanyDAL._requirePositiveInt(
        userId,
        "userId"
      );

    const entrepriseId =
      UserCompanyDAL._requirePositiveInt(
        companyId,
        "companyId"
      );

    const demandeurId =
      UserCompanyDAL._requirePositiveInt(
        requestedByUserId,
        "requestedByUserId"
      );

    try {

      const pool = await poolPromise;

      const result = await pool.request()

        .input(
          "demandeurId",
          sql.Int,
          demandeurId
        )

        .input(
          "utilisateurId",
          sql.Int,
          utilisateurId
        )

        .input(
          "entrepriseId",
          sql.Int,
          entrepriseId
        )

        .execute(
          "dbo.uspObtenirRolesUtilisateurEntreprise"
        );

      return (result.recordset || []).map((row) => ({

        userCompanyId:
          row.utilisateurEntrepriseId,

        userId:
          row.utilisateurId,

        companyId:
          row.entrepriseId,

        vcCompanyName:
          row.vcNomEntreprise,

        roleId:
          row.roleId,

        roleCode:
          UserCompanyDAL._normalizeRole(
            row.vcCodeRole
          ),

        roleName:
          row.vcRole ?? null,

        dtAssignedAt:
          row.dtAttribution ?? null,

        btEnabled:
          row.btActif === true ||
          row.btActif === 1

      }));

    } catch (err) {

      throw UserCompanyDAL._mapSqlError(err);

    }
  }

  /* =====================================================
     6. LISTE DES UTILISATEURS D'UNE ENTREPRISE

     Reutilisation de :

     UserDAL.listByCompany()

     Procedure SQL :

     uspListerUtilisateursParEntreprise

     Les autorisations sont controlees par SQL Server.
     ===================================================== */

  static async listUsers(
    companyId,
    requestedByUserId = null,
    btIsActive = null
  ) {

    const entrepriseId =
      UserCompanyDAL._requirePositiveInt(
        companyId,
        "companyId"
      );

    const demandeurId =
      UserCompanyDAL._requirePositiveInt(
        requestedByUserId,
        "requestedByUserId"
      );

    if (
      btIsActive !== null &&
      btIsActive !== true &&
      btIsActive !== false &&
      btIsActive !== 1 &&
      btIsActive !== 0
    ) {
      const error = new Error(
        "Le filtre de statut est invalide."
      );

      error.status = 400;

      throw error;
    }

    const utilisateurs =
      await UserDAL.listByCompany(
        entrepriseId,
        demandeurId,
        btIsActive
      );

    return utilisateurs.map((user) => ({

      ...user,

      userCompanyId:
        user.userCompanyId ??
        user.utilisateurEntrepriseId ??
        null,

      userId:
        user.userId,

      companyId:
        user.companyId ?? entrepriseId,

      roleId:
        user.roleId,

      roleCode:
        UserCompanyDAL._normalizeRole(
          user.roleCode
        ),

      roleName:
        user.vcRole ?? null,

      dtAssignedAt:
        user.dtAssignedAt ??
        user.dtAttribution ??
        null

    }));
  }

  /* =====================================================
     7. REVOCATION D'UNE AFFECTATION

     La revocation directe est desactivee provisoirement.

     La desactivation d'un compte doit passer par :

     UserDAL.setActive()

     Procedure :

     uspModifierStatutUtilisateur

     Une revocation et une desactivation sont deux
     operations metier differentes.

     Aucune affectation historique n'est supprimee.
     ===================================================== */

  static async revoke(
    userCompanyId,
    requestedByUserId = null
  ) {

    throw UserCompanyDAL._operationUnavailable(
      "La révocation directe d'une affectation n'est pas disponible. " +
      "La désactivation d'un compte doit passer par le module utilisateur."
    );
  }
}

module.exports = UserCompanyDAL;