USE [GestionsBoutiquesV3];
GO

SET ANSI_NULLS ON;
GO

SET QUOTED_IDENTIFIER ON;
GO


/* ============================================================
   MODULE ENTREPRISE - GESTIONS BOUTIQUES V3

   PROCEDURES :
   1. uspListerEntreprises
   2. uspListerEntreprisesUtilisateur
   3. uspObtenirEntrepriseParId
   4. uspModifierEntreprise
   5. uspModifierStatutEntreprise

   REGLES :
   - SUPER_ADMIN : administration de la plateforme.
   - ADMIN : gestion de sa propre entreprise.
   - MANAGER et CAISSIER : consultation de leur entreprise.
   - Aucune suppression physique.
   - Creation via le processus d'inscription administrateur.
   - Aucune modification de la structure de la base.
   ============================================================ */


/* ============================================================
   1. LISTER LES ENTREPRISES

   Autorisation : SUPER_ADMIN uniquement.

   @btActif = NULL : toutes les entreprises.
   @btActif = 1    : entreprises actives.
   @btActif = 0    : entreprises desactivees.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspListerEntreprises
    @demandeurId INT,
    @btActif BIT = NULL
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @dtMaintenant DATETIME2(0) = SYSUTCDATETIME();

    -- Verification du demandeur
    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51300, 'Identifiant du demandeur invalide.', 1;

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51301, 'Utilisateur introuvable ou desactive.', 1;

    -- Verification du role global
    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateurRoleGlobal AS urg
        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = urg.roleId
        WHERE urg.utilisateurId = @demandeurId
          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant
          AND r.vcCode = 'SUPER_ADMIN'
          AND r.btActif = 1
          AND r.btPlateforme = 1
          AND r.entrepriseId IS NULL
    )
        THROW 51302, 'Acces refuse. Operation reservee au SUPER_ADMIN.', 1;

    -- Liste des entreprises
    SELECT
        e.entrepriseId,
        e.vcNomEntreprise,
        e.vcRccm,
        e.vcNumeroTelephone,
        e.vcEmail,
        e.vcAdresse,
        e.vcUrlLogo,
        e.vcDevise,
        e.btActif,
        e.dtCreation,
        e.dtLastUpdate
    FROM dbo.tblEntreprise AS e
    WHERE @btActif IS NULL
       OR e.btActif = @btActif
    ORDER BY
        e.vcNomEntreprise,
        e.entrepriseId;
END;
GO

PRINT '01 - uspListerEntreprises : lot execute.';
GO


/* ============================================================
   2. LISTER LES ENTREPRISES DU DEMANDEUR

   ADMIN, MANAGER et CAISSIER :
   - Retourne uniquement leur entreprise active.

   SUPER_ADMIN :
   - Retourne une liste vide.
   - Le role global ne constitue pas une affectation entreprise.

   Le systeme applique la regle mono-entreprise.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspListerEntreprisesUtilisateur
    @demandeurId INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @dtMaintenant DATETIME2(0) = SYSUTCDATETIME();

    -- Verification du demandeur
    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51310, 'Identifiant du demandeur invalide.', 1;

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51311, 'Utilisateur introuvable ou desactive.', 1;

    -- Le SUPER_ADMIN ne possede pas d'entreprise d'affectation
    IF EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateurRoleGlobal AS urg
        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = urg.roleId
        WHERE urg.utilisateurId = @demandeurId
          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant
          AND r.vcCode = 'SUPER_ADMIN'
          AND r.btActif = 1
          AND r.btPlateforme = 1
          AND r.entrepriseId IS NULL
    )
    BEGIN
        -- Retourne un resultat vide avec la structure attendue
        SELECT
            e.entrepriseId,
            e.vcNomEntreprise,
            e.vcRccm,
            e.vcNumeroTelephone,
            e.vcEmail,
            e.vcAdresse,
            e.vcUrlLogo,
            e.vcDevise,
            e.btActif,
            e.dtCreation,
            e.dtLastUpdate,
            r.roleId,
            r.vcCode AS vcCodeRole,
            r.vcRole
        FROM dbo.tblEntreprise AS e
        CROSS JOIN dbo.tblRefRole AS r
        WHERE 1 = 0;

        RETURN;
    END;

    -- Verification de la regle mono-entreprise
    IF (
        SELECT COUNT(DISTINCT ue.entrepriseId)
        FROM dbo.tblUtilisateurEntreprise AS ue
        WHERE ue.utilisateurId = @demandeurId
          AND ue.btActif = 1
          AND ue.dtFin IS NULL
    ) > 1
        THROW 51312, 'Utilisateur affecte a plusieurs entreprises.', 1;

    -- Retourne uniquement l'entreprise autorisee
    SELECT
        e.entrepriseId,
        e.vcNomEntreprise,
        e.vcRccm,
        e.vcNumeroTelephone,
        e.vcEmail,
        e.vcAdresse,
        e.vcUrlLogo,
        e.vcDevise,
        e.btActif,
        e.dtCreation,
        e.dtLastUpdate,
        r.roleId,
        r.vcCode AS vcCodeRole,
        r.vcRole
    FROM dbo.tblUtilisateurEntreprise AS ue
    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId
    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId
    WHERE ue.utilisateurId = @demandeurId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= @dtMaintenant
      AND e.btActif = 1
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND r.vcCode IN ('ADMIN', 'MANAGER', 'CAISSIER')
      AND (
          r.entrepriseId IS NULL
          OR r.entrepriseId = e.entrepriseId
      )
    ORDER BY e.vcNomEntreprise;
END;
GO

PRINT '02 - uspListerEntreprisesUtilisateur : lot execute.';
GO


/* ============================================================
   3. OBTENIR UNE ENTREPRISE PAR IDENTIFIANT

   SUPER_ADMIN :
   - Peut consulter toutes les entreprises.

   ADMIN, MANAGER et CAISSIER :
   - Peuvent consulter uniquement leur entreprise active.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspObtenirEntrepriseParId
    @demandeurId INT,
    @entrepriseId INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @dtMaintenant DATETIME2(0) = SYSUTCDATETIME();
    DECLARE @btSuperAdmin BIT = 0;

    -- Validation des identifiants
    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51320, 'Identifiant du demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51321, 'Identifiant entreprise invalide.', 1;

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51322, 'Utilisateur introuvable ou desactive.', 1;

    -- Identification du SUPER_ADMIN
    IF EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateurRoleGlobal AS urg
        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = urg.roleId
        WHERE urg.utilisateurId = @demandeurId
          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant
          AND r.vcCode = 'SUPER_ADMIN'
          AND r.btActif = 1
          AND r.btPlateforme = 1
          AND r.entrepriseId IS NULL
    )
        SET @btSuperAdmin = 1;

    -- Verification du perimetre entreprise
    IF @btSuperAdmin = 0
    BEGIN
        IF (
            SELECT COUNT(DISTINCT ue.entrepriseId)
            FROM dbo.tblUtilisateurEntreprise AS ue
            WHERE ue.utilisateurId = @demandeurId
              AND ue.btActif = 1
              AND ue.dtFin IS NULL
        ) > 1
            THROW 51323, 'Utilisateur affecte a plusieurs entreprises.', 1;

        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurEntreprise AS ue
            INNER JOIN dbo.tblEntreprise AS e
                ON e.entrepriseId = ue.entrepriseId
            INNER JOIN dbo.tblRefRole AS r
                ON r.roleId = ue.roleId
            WHERE ue.utilisateurId = @demandeurId
              AND ue.entrepriseId = @entrepriseId
              AND ue.btActif = 1
              AND ue.dtFin IS NULL
              AND ue.dtAttribution <= @dtMaintenant
              AND e.btActif = 1
              AND r.btActif = 1
              AND r.btPlateforme = 0
              AND r.vcCode IN ('ADMIN', 'MANAGER', 'CAISSIER')
              AND (
                  r.entrepriseId IS NULL
                  OR r.entrepriseId = ue.entrepriseId
              )
        )
            THROW 51324, 'Acces refuse a cette entreprise.', 1;
    END;

    -- Verification de l'existence de l'entreprise
    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblEntreprise
        WHERE entrepriseId = @entrepriseId
    )
        THROW 51325, 'Entreprise introuvable.', 1;

    -- Retourne les informations de l'entreprise
    SELECT
        e.entrepriseId,
        e.vcNomEntreprise,
        e.vcRccm,
        e.vcNumeroTelephone,
        e.vcEmail,
        e.vcAdresse,
        e.vcUrlLogo,
        e.vcDevise,
        e.btActif,
        e.dtCreation,
        e.dtLastUpdate
    FROM dbo.tblEntreprise AS e
    WHERE e.entrepriseId = @entrepriseId
      AND (
          @btSuperAdmin = 1
          OR e.btActif = 1
      );
END;
GO

PRINT '03 - uspObtenirEntrepriseParId : lot execute.';
GO


/* ============================================================
   4. MODIFIER LES INFORMATIONS D'UNE ENTREPRISE

   Autorisations :
   - SUPER_ADMIN : toutes les entreprises.
   - ADMIN : uniquement sa propre entreprise active.

   Modification partielle :
   - Parametre NULL : conserver la valeur existante.
   - Chaine vide : effacer un champ facultatif.
   - Nom vide : interdit.

   La devise et le statut ne sont pas modifiables ici.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspModifierEntreprise
    @demandeurId INT,
    @entrepriseId INT,
    @vcNomEntreprise VARCHAR(60) = NULL,
    @vcRccm VARCHAR(50) = NULL,
    @vcNumeroTelephone VARCHAR(20) = NULL,
    @vcEmail NVARCHAR(100) = NULL,
    @vcAdresse VARCHAR(150) = NULL,
    @vcUrlLogo VARCHAR(255) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0) = SYSUTCDATETIME();
    DECLARE @btSuperAdmin BIT = 0;
    DECLARE @btEntrepriseActive BIT;

    -- Validation des parametres
    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51330, 'Identifiant du demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51331, 'Identifiant entreprise invalide.', 1;

    IF @vcNomEntreprise IS NOT NULL
       AND LTRIM(RTRIM(@vcNomEntreprise)) = ''
        THROW 51332, 'Le nom entreprise ne peut pas etre vide.', 1;

    BEGIN TRY

        BEGIN TRANSACTION;

        -- Verification du demandeur
        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51333, 'Utilisateur introuvable ou desactive.', 1;

        -- Verification du role global
        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS urg WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r WITH (HOLDLOCK)
                ON r.roleId = urg.roleId
            WHERE urg.utilisateurId = @demandeurId
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND urg.dtAttribution <= @dtMaintenant
              AND r.vcCode = 'SUPER_ADMIN'
              AND r.btActif = 1
              AND r.btPlateforme = 1
              AND r.entrepriseId IS NULL
        )
            SET @btSuperAdmin = 1;

        -- Verification des droits de l'administrateur
        IF @btSuperAdmin = 0
        BEGIN
            IF (
                SELECT COUNT(DISTINCT ue.entrepriseId)
                FROM dbo.tblUtilisateurEntreprise AS ue WITH (HOLDLOCK)
                WHERE ue.utilisateurId = @demandeurId
                  AND ue.btActif = 1
                  AND ue.dtFin IS NULL
            ) > 1
                THROW 51334, 'Utilisateur affecte a plusieurs entreprises.', 1;

            IF NOT EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateurEntreprise AS ue WITH (HOLDLOCK)
                INNER JOIN dbo.tblRefRole AS r WITH (HOLDLOCK)
                    ON r.roleId = ue.roleId
                WHERE ue.utilisateurId = @demandeurId
                  AND ue.entrepriseId = @entrepriseId
                  AND ue.btActif = 1
                  AND ue.dtFin IS NULL
                  AND ue.dtAttribution <= @dtMaintenant
                  AND r.vcCode = 'ADMIN'
                  AND r.btActif = 1
                  AND r.btPlateforme = 0
                  AND (
                      r.entrepriseId IS NULL
                      OR r.entrepriseId = ue.entrepriseId
                  )
            )
                THROW 51335, 'Acces refuse. Modification non autorisee.', 1;
        END;

        -- Verrouillage de l'entreprise
        SELECT
            @btEntrepriseActive = btActif
        FROM dbo.tblEntreprise WITH (UPDLOCK, HOLDLOCK)
        WHERE entrepriseId = @entrepriseId;

        IF @btEntrepriseActive IS NULL
            THROW 51336, 'Entreprise introuvable.', 1;

        IF @btSuperAdmin = 0 AND @btEntrepriseActive = 0
            THROW 51337, 'Cette entreprise est desactivee.', 1;

        -- Mise a jour partielle
        UPDATE dbo.tblEntreprise
        SET
            vcNomEntreprise = CASE
                WHEN @vcNomEntreprise IS NULL
                    THEN vcNomEntreprise
                ELSE LTRIM(RTRIM(@vcNomEntreprise))
            END,

            vcRccm = CASE
                WHEN @vcRccm IS NULL
                    THEN vcRccm
                ELSE NULLIF(LTRIM(RTRIM(@vcRccm)), '')
            END,

            vcNumeroTelephone = CASE
                WHEN @vcNumeroTelephone IS NULL
                    THEN vcNumeroTelephone
                ELSE NULLIF(LTRIM(RTRIM(@vcNumeroTelephone)), '')
            END,

            vcEmail = CASE
                WHEN @vcEmail IS NULL
                    THEN vcEmail
                ELSE NULLIF(LTRIM(RTRIM(@vcEmail)), '')
            END,

            vcAdresse = CASE
                WHEN @vcAdresse IS NULL
                    THEN vcAdresse
                ELSE NULLIF(LTRIM(RTRIM(@vcAdresse)), '')
            END,

            vcUrlLogo = CASE
                WHEN @vcUrlLogo IS NULL
                    THEN vcUrlLogo
                ELSE NULLIF(LTRIM(RTRIM(@vcUrlLogo)), '')
            END,

            dtLastUpdate = SYSUTCDATETIME()

        WHERE entrepriseId = @entrepriseId;

        -- Memorisation du resultat avant validation
        DECLARE @Resultat TABLE (
            entrepriseId INT,
            vcNomEntreprise VARCHAR(60),
            vcRccm VARCHAR(50),
            vcNumeroTelephone VARCHAR(20),
            vcEmail NVARCHAR(100),
            vcAdresse VARCHAR(150),
            vcUrlLogo VARCHAR(255),
            vcDevise VARCHAR(3),
            btActif BIT,
            dtCreation DATETIME2(0),
            dtLastUpdate DATETIME2(0)
        );

        INSERT INTO @Resultat
        SELECT
            entrepriseId,
            vcNomEntreprise,
            vcRccm,
            vcNumeroTelephone,
            vcEmail,
            vcAdresse,
            vcUrlLogo,
            vcDevise,
            btActif,
            dtCreation,
            dtLastUpdate
        FROM dbo.tblEntreprise
        WHERE entrepriseId = @entrepriseId;

        COMMIT TRANSACTION;

        SELECT *
        FROM @Resultat;

    END TRY
    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;
END;
GO

PRINT '04 - uspModifierEntreprise : lot execute.';
GO


/* ============================================================
   5. MODIFIER LE STATUT D'UNE ENTREPRISE

   Autorisation : SUPER_ADMIN uniquement.

   @btActif = 0 : desactiver.
   @btActif = 1 : reactiver.

   Aucune suppression de donnees.
   Aucune modification individuelle des utilisateurs.
   Aucune modification individuelle des boutiques.

   Une entreprise avec une session de caisse ouverte
   ne peut pas etre desactivee.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspModifierStatutEntreprise
    @demandeurId INT,
    @entrepriseId INT,
    @btActif BIT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0) = SYSUTCDATETIME();
    DECLARE @btAncienStatut BIT;
    DECLARE @btModification BIT = 0;

    -- Validation des parametres
    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51340, 'Identifiant du demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51341, 'Identifiant entreprise invalide.', 1;

    IF @btActif IS NULL
        THROW 51342, 'Le nouveau statut est obligatoire.', 1;

    BEGIN TRY

        BEGIN TRANSACTION;

        -- Verification du demandeur
        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51343, 'Utilisateur introuvable ou desactive.', 1;

        -- Verification du SUPER_ADMIN
        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS urg WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r WITH (HOLDLOCK)
                ON r.roleId = urg.roleId
            WHERE urg.utilisateurId = @demandeurId
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND urg.dtAttribution <= @dtMaintenant
              AND r.vcCode = 'SUPER_ADMIN'
              AND r.btActif = 1
              AND r.btPlateforme = 1
              AND r.entrepriseId IS NULL
        )
            THROW 51344, 'Acces refuse. Operation reservee au SUPER_ADMIN.', 1;

        -- Verrouillage de l'entreprise
        SELECT
            @btAncienStatut = btActif
        FROM dbo.tblEntreprise WITH (UPDLOCK, HOLDLOCK)
        WHERE entrepriseId = @entrepriseId;

        IF @btAncienStatut IS NULL
            THROW 51345, 'Entreprise introuvable.', 1;

        -- Modification uniquement si le statut change
        IF @btAncienStatut <> @btActif
        BEGIN

            -- Controle avant desactivation
            IF @btActif = 0
            BEGIN

                IF EXISTS (
                    SELECT 1
                    FROM dbo.tblSessionCaisse AS sc WITH (HOLDLOCK)
                    INNER JOIN dbo.tblCaisse AS c WITH (HOLDLOCK)
                        ON c.caisseId = sc.caisseId
                    INNER JOIN dbo.tblBoutique AS b WITH (HOLDLOCK)
                        ON b.boutiqueId = c.boutiqueId
                    WHERE b.entrepriseId = @entrepriseId
                      AND sc.dtFermeture IS NULL
                )
                    THROW 51346, 'Desactivation impossible : une session de caisse est ouverte.', 1;

            END;

            -- Modification du statut entreprise uniquement
            UPDATE dbo.tblEntreprise
            SET
                btActif = @btActif,
                dtLastUpdate = SYSUTCDATETIME()
            WHERE entrepriseId = @entrepriseId;

            SET @btModification = 1;

        END;

        COMMIT TRANSACTION;

        -- Resultat de l'operation
        SELECT
            @entrepriseId AS entrepriseId,
            @btAncienStatut AS btAncienStatut,
            @btActif AS btActif,
            @btModification AS btModification,

            CAST(1 AS BIT) AS btSucces,

            CASE
                WHEN @btModification = 0 AND @btActif = 1
                    THEN 'Entreprise deja active.'

                WHEN @btModification = 0 AND @btActif = 0
                    THEN 'Entreprise deja desactivee.'

                WHEN @btActif = 1
                    THEN 'Entreprise reactivee avec succes.'

                ELSE 'Entreprise desactivee avec succes.'
            END AS vcMessage;

    END TRY
    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;
END;
GO

PRINT '05 - uspModifierStatutEntreprise : lot execute.';
GO


/* ============================================================
   VERIFICATION DE L'INSTALLATION
   ============================================================ */

SELECT
    name AS NomProcedure,
    create_date AS DateCreation,
    modify_date AS DateModification
FROM sys.procedures
WHERE schema_id = SCHEMA_ID('dbo')
  AND name IN (
      'uspListerEntreprises',
      'uspListerEntreprisesUtilisateur',
      'uspObtenirEntrepriseParId',
      'uspModifierEntreprise',
      'uspModifierStatutEntreprise'
  )
ORDER BY name;
GO

SELECT COUNT(*) AS NombreProceduresEntreprise
FROM sys.procedures
WHERE schema_id = SCHEMA_ID('dbo')
  AND name IN (
      'uspListerEntreprises',
      'uspListerEntreprisesUtilisateur',
      'uspObtenirEntrepriseParId',
      'uspModifierEntreprise',
      'uspModifierStatutEntreprise'
  );
GO

SELECT COUNT(*) AS NombreTotalProcedures
FROM sys.procedures;
GO