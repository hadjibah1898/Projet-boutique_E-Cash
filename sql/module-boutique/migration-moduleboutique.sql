
USE [GestionsBoutiquesV3];
GO

SET ANSI_NULLS ON;
GO

SET QUOTED_IDENTIFIER ON;
GO

/* ============================================================
   MIGRATION MODULE 07 : GESTION DES BOUTIQUES

   Base : GestionsBoutiquesV3

   Procedures :
   01. uspCreerBoutique
   02. uspListerBoutiquesEntreprise
   03. uspObtenirBoutiqueParId
   04. uspModifierBoutique
   05. uspModifierStatutBoutique

   Aucune modification des tables.
   Aucun quota commercial.
   Aucune suppression physique.
   ============================================================ */


/* ============================================================
   P01 : CREATION D'UNE BOUTIQUE
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspCreerBoutique

    @demandeurId INT,
    @entrepriseId INT,
    @vcCodeBoutique VARCHAR(20),
    @vcNomBoutique VARCHAR(60),
    @vcAdresse VARCHAR(150) = NULL,
    @vcCodeTypeBoutique VARCHAR(35) = 'MAGASIN_PRINCIPAL'

AS
BEGIN

    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    SET @vcCodeBoutique =
        UPPER(LTRIM(RTRIM(@vcCodeBoutique)));

    SET @vcNomBoutique =
        LTRIM(RTRIM(@vcNomBoutique));

    SET @vcAdresse =
        NULLIF(LTRIM(RTRIM(@vcAdresse)), '');

    SET @vcCodeTypeBoutique =
        UPPER(LTRIM(RTRIM(@vcCodeTypeBoutique)));

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51500, 'Demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51501, 'Entreprise invalide.', 1;

    IF @vcCodeBoutique IS NULL OR @vcCodeBoutique = ''
        THROW 51502, 'Code boutique obligatoire.', 1;

    IF @vcNomBoutique IS NULL OR @vcNomBoutique = ''
        THROW 51503, 'Nom boutique obligatoire.', 1;

    IF @vcCodeTypeBoutique IS NULL
       OR @vcCodeTypeBoutique NOT IN
       (
           'MAGASIN_PRINCIPAL',
           'SECONDAIRE'
       )
        THROW 51504, 'Type de boutique invalide.', 1;

    DECLARE @boutiqueId INT;
    DECLARE @typeBoutiqueId INT;
    DECLARE @resultatVerrou INT;
    DECLARE @vcRessourceVerrou NVARCHAR(255);
    DECLARE @dtMaintenant DATETIME2(0);

    DECLARE @Resultat TABLE
    (
        boutiqueId INT,
        entrepriseId INT,
        typeBoutiqueId INT,
        vcCodeTypeBoutique VARCHAR(35),
        vcTypeBoutique NVARCHAR(100),
        vcCodeBoutique VARCHAR(20),
        vcNomBoutique VARCHAR(60),
        vcAdresse VARCHAR(150),
        userId INT,
        btActif BIT,
        dtCreation DATETIME2(0),
        dtLastUpdate DATETIME2(0)
    );

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* Verification du demandeur */

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51505,
                'Demandeur introuvable ou desactive.', 1;

        /* Interdiction des utilisateurs plateforme */

        IF EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS ug
                WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = ug.roleId
            WHERE ug.utilisateurId = @demandeurId
              AND ug.btActif = 1
              AND ug.dtFin IS NULL
              AND ug.dtAttribution <= SYSUTCDATETIME()
              AND r.btActif = 1
              AND r.btPlateforme = 1
        )
            THROW 51506,
                'Creation interdite aux utilisateurs plateforme.', 1;

        /* Une seule affectation entreprise active */

        IF
        (
            SELECT COUNT_BIG(*)
            FROM dbo.tblUtilisateurEntreprise
                WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
              AND dtFin IS NULL
        ) <> 1
            THROW 51507,
                'Affectations entreprise incoherentes.', 1;

        /* Verification du role ADMIN */

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateurEntreprise AS ue
                WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = ue.roleId
            WHERE ue.utilisateurId = @demandeurId
              AND ue.entrepriseId = @entrepriseId
              AND ue.btActif = 1
              AND ue.dtFin IS NULL
              AND ue.dtAttribution <= SYSUTCDATETIME()
              AND r.btActif = 1
              AND r.btPlateforme = 0
              AND r.vcCode = 'ADMIN'
              AND
              (
                  r.entrepriseId IS NULL
                  OR r.entrepriseId = @entrepriseId
              )
        )
            THROW 51508,
                'Creation de boutique non autorisee.', 1;

        /* Verrou commun aux operations boutique */

        SET @vcRessourceVerrou =
            CONCAT(N'GestionBoutiquesV3:', @entrepriseId);

        EXEC @resultatVerrou = sys.sp_getapplock
            @Resource = @vcRessourceVerrou,
            @LockMode = 'Exclusive',
            @LockOwner = 'Transaction',
            @LockTimeout = 10000;

        IF @resultatVerrou < 0
            THROW 51509,
                'Operation boutique deja en cours.', 1;

        /* Verification de l'entreprise */

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblEntreprise
                WITH (UPDLOCK, HOLDLOCK)
            WHERE entrepriseId = @entrepriseId
              AND btActif = 1
        )
            THROW 51510,
                'Entreprise inaccessible ou desactivee.', 1;

        /* Resolution du type depuis la vue */

        SELECT
            @typeBoutiqueId = typeBoutiqueId
        FROM dbo.vwTypeBoutique WITH (HOLDLOCK)
        WHERE vcCode = @vcCodeTypeBoutique
          AND btActif = 1;

        IF @typeBoutiqueId IS NULL
            THROW 51511,
                'Type de boutique indisponible.', 1;

        /* Verification du code unique */

        IF EXISTS
        (
            SELECT 1
            FROM dbo.tblBoutique
                WITH (UPDLOCK, HOLDLOCK)
            WHERE entrepriseId = @entrepriseId
              AND vcCodeBoutique = @vcCodeBoutique
        )
            THROW 51512,
                'Ce code boutique existe deja.', 1;

        /* La premiere boutique doit etre principale */

        IF @vcCodeTypeBoutique = 'SECONDAIRE'
           AND NOT EXISTS
           (
               SELECT 1
               FROM dbo.tblBoutique WITH (HOLDLOCK)
               WHERE entrepriseId = @entrepriseId
           )
            THROW 51513,
                'La premiere boutique doit etre principale.', 1;

        /* Une seule principale active */

        IF @vcCodeTypeBoutique = 'MAGASIN_PRINCIPAL'
           AND EXISTS
           (
               SELECT 1
               FROM dbo.tblBoutique AS b
                   WITH (UPDLOCK, HOLDLOCK)
               INNER JOIN dbo.vwTypeBoutique AS t
                   ON t.typeBoutiqueId = b.typeBoutiqueId
               WHERE b.entrepriseId = @entrepriseId
                 AND b.btActif = 1
                 AND t.vcCode = 'MAGASIN_PRINCIPAL'
           )
            THROW 51514,
                'Une boutique principale active existe deja.', 1;

        /* Creation */

        INSERT INTO dbo.tblBoutique
        (
            entrepriseId,
            typeBoutiqueId,
            vcCodeBoutique,
            vcNomBoutique,
            vcAdresse,
            userId,
            btActif,
            dtCreation,
            dtLastUpdate
        )
        VALUES
        (
            @entrepriseId,
            @typeBoutiqueId,
            @vcCodeBoutique,
            @vcNomBoutique,
            @vcAdresse,
            @demandeurId,
            1,
            @dtMaintenant,
            @dtMaintenant
        );

        SET @boutiqueId =
            CONVERT(INT, SCOPE_IDENTITY());

        INSERT INTO @Resultat

        SELECT
            b.boutiqueId,
            b.entrepriseId,
            b.typeBoutiqueId,
            t.vcCode,
            t.vcLibelle,
            b.vcCodeBoutique,
            b.vcNomBoutique,
            b.vcAdresse,
            b.userId,
            b.btActif,
            b.dtCreation,
            b.dtLastUpdate

        FROM dbo.tblBoutique AS b

        INNER JOIN dbo.vwTypeBoutique AS t
            ON t.typeBoutiqueId = b.typeBoutiqueId

        WHERE b.boutiqueId = @boutiqueId;

        COMMIT TRANSACTION;

        SELECT * FROM @Resultat;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;

END;
GO


/* ============================================================
   P02 : LISTE DES BOUTIQUES D'UNE ENTREPRISE

   @btActif = NULL : toutes les boutiques
   @btActif = 1    : boutiques actives
   @btActif = 0    : boutiques desactivees

   ADMIN : toutes les boutiques de son entreprise.
   MANAGER / CAISSIER : boutique active affectee.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspListerBoutiquesEntreprise

    @demandeurId INT,
    @entrepriseId INT,
    @btActif BIT = NULL

AS
BEGIN

    SET NOCOUNT ON;

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51520, 'Demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51521, 'Entreprise invalide.', 1;

    DECLARE @vcCodeRole VARCHAR(20);

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51522,
            'Demandeur introuvable ou desactive.', 1;

    IF EXISTS
    (
        SELECT 1
        FROM dbo.tblUtilisateurRoleGlobal AS ug
        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = ug.roleId
        WHERE ug.utilisateurId = @demandeurId
          AND ug.btActif = 1
          AND ug.dtFin IS NULL
          AND ug.dtAttribution <= SYSUTCDATETIME()
          AND r.btActif = 1
          AND r.btPlateforme = 1
    )
        THROW 51523,
            'Acces operationnel interdit.', 1;

    IF
    (
        SELECT COUNT_BIG(*)
        FROM dbo.tblUtilisateurEntreprise
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
          AND dtFin IS NULL
    ) <> 1
        THROW 51524,
            'Affectations entreprise incoherentes.', 1;

    SELECT
        @vcCodeRole = r.vcCode

    FROM dbo.tblUtilisateurEntreprise AS ue

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId

    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    WHERE ue.utilisateurId = @demandeurId
      AND ue.entrepriseId = @entrepriseId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= SYSUTCDATETIME()
      AND e.btActif = 1
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND r.vcCode IN ('ADMIN', 'MANAGER', 'CAISSIER')
      AND
      (
          r.entrepriseId IS NULL
          OR r.entrepriseId = @entrepriseId
      );

    IF @vcCodeRole IS NULL
        THROW 51525,
            'Entreprise inaccessible ou non autorisee.', 1;

    /* Controle de l'affectation du personnel */

    IF @vcCodeRole IN ('MANAGER', 'CAISSIER')
    BEGIN

        IF
        (
            SELECT COUNT_BIG(*)
            FROM dbo.tblUtilisateurBoutique
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
              AND dtFin IS NULL
        ) <> 1
            THROW 51526,
                'Affectations boutique incoherentes.', 1;

    END;

    /* Liste selon les droits */

    SELECT
        b.boutiqueId,
        b.entrepriseId,
        b.typeBoutiqueId,
        t.vcCode AS vcCodeTypeBoutique,
        t.vcLibelle AS vcTypeBoutique,
        b.vcCodeBoutique,
        b.vcNomBoutique,
        b.vcAdresse,
        b.userId,
        b.btActif,
        b.dtCreation,
        b.dtLastUpdate

    FROM dbo.tblBoutique AS b

    INNER JOIN dbo.vwTypeBoutique AS t
        ON t.typeBoutiqueId = b.typeBoutiqueId

    WHERE b.entrepriseId = @entrepriseId

      AND
      (
          @btActif IS NULL
          OR b.btActif = @btActif
      )

      AND
      (
          @vcCodeRole = 'ADMIN'

          OR
          (
              @vcCodeRole IN ('MANAGER', 'CAISSIER')
              AND b.btActif = 1

              AND EXISTS
              (
                  SELECT 1
                  FROM dbo.tblUtilisateurBoutique AS ub
                  WHERE ub.utilisateurId = @demandeurId
                    AND ub.boutiqueId = b.boutiqueId
                    AND ub.btActif = 1
                    AND ub.dtFin IS NULL
                    AND ub.dtDebut <= SYSUTCDATETIME()
              )
          )
      )

    ORDER BY
        b.btActif DESC,
        t.iOrdreTri,
        b.vcNomBoutique,
        b.boutiqueId;

END;
GO


/* ============================================================
   P03 : CONSULTATION D'UNE BOUTIQUE
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspObtenirBoutiqueParId

    @demandeurId INT,
    @entrepriseId INT,
    @boutiqueId INT

AS
BEGIN

    SET NOCOUNT ON;

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51530, 'Demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51531, 'Entreprise invalide.', 1;

    IF @boutiqueId IS NULL OR @boutiqueId <= 0
        THROW 51532, 'Boutique invalide.', 1;

    DECLARE @vcCodeRole VARCHAR(20);

    IF NOT EXISTS
    (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51533,
            'Demandeur introuvable ou desactive.', 1;

    IF EXISTS
    (
        SELECT 1
        FROM dbo.tblUtilisateurRoleGlobal AS ug
        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = ug.roleId
        WHERE ug.utilisateurId = @demandeurId
          AND ug.btActif = 1
          AND ug.dtFin IS NULL
          AND ug.dtAttribution <= SYSUTCDATETIME()
          AND r.btActif = 1
          AND r.btPlateforme = 1
    )
        THROW 51534,
            'Acces operationnel interdit.', 1;

    IF
    (
        SELECT COUNT_BIG(*)
        FROM dbo.tblUtilisateurEntreprise
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
          AND dtFin IS NULL
    ) <> 1
        THROW 51535,
            'Affectations entreprise incoherentes.', 1;

    SELECT
        @vcCodeRole = r.vcCode

    FROM dbo.tblUtilisateurEntreprise AS ue

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId

    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    WHERE ue.utilisateurId = @demandeurId
      AND ue.entrepriseId = @entrepriseId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= SYSUTCDATETIME()
      AND e.btActif = 1
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND r.vcCode IN ('ADMIN', 'MANAGER', 'CAISSIER')
      AND
      (
          r.entrepriseId IS NULL
          OR r.entrepriseId = @entrepriseId
      );

    IF @vcCodeRole IS NULL
        THROW 51536,
            'Boutique inaccessible ou non autorisee.', 1;

    IF @vcCodeRole IN ('MANAGER', 'CAISSIER')
    BEGIN

        IF
        (
            SELECT COUNT_BIG(*)
            FROM dbo.tblUtilisateurBoutique
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
              AND dtFin IS NULL
        ) <> 1
            THROW 51537,
                'Affectations boutique incoherentes.', 1;

    END;

    SELECT
        b.boutiqueId,
        b.entrepriseId,
        b.typeBoutiqueId,
        t.vcCode AS vcCodeTypeBoutique,
        t.vcLibelle AS vcTypeBoutique,
        b.vcCodeBoutique,
        b.vcNomBoutique,
        b.vcAdresse,
        b.userId,
        b.btActif,
        b.dtCreation,
        b.dtLastUpdate

    FROM dbo.tblBoutique AS b

    INNER JOIN dbo.vwTypeBoutique AS t
        ON t.typeBoutiqueId = b.typeBoutiqueId

    WHERE b.boutiqueId = @boutiqueId
      AND b.entrepriseId = @entrepriseId

      AND
      (
          @vcCodeRole = 'ADMIN'

          OR
          (
              @vcCodeRole IN ('MANAGER', 'CAISSIER')
              AND b.btActif = 1

              AND EXISTS
              (
                  SELECT 1
                  FROM dbo.tblUtilisateurBoutique AS ub
                  WHERE ub.utilisateurId = @demandeurId
                    AND ub.boutiqueId = b.boutiqueId
                    AND ub.btActif = 1
                    AND ub.dtFin IS NULL
                    AND ub.dtDebut <= SYSUTCDATETIME()
              )
          )
      );

    IF @@ROWCOUNT = 0
        THROW 51538,
            'Boutique introuvable ou inaccessible.', 1;

END;
GO


/* ============================================================
   P04 : MODIFICATION D'UNE BOUTIQUE

   NULL : conserver la valeur actuelle.
   Adresse vide : supprimer l'adresse.
   Code et type non modifiables dans cette version.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspModifierBoutique

    @demandeurId INT,
    @entrepriseId INT,
    @boutiqueId INT,
    @vcNomBoutique VARCHAR(60) = NULL,
    @vcAdresse VARCHAR(150) = NULL

AS
BEGIN

    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51540, 'Demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51541, 'Entreprise invalide.', 1;

    IF @boutiqueId IS NULL OR @boutiqueId <= 0
        THROW 51542, 'Boutique invalide.', 1;

    IF @vcNomBoutique IS NOT NULL
       AND LTRIM(RTRIM(@vcNomBoutique)) = ''
        THROW 51543, 'Nom boutique obligatoire.', 1;

    IF @vcNomBoutique IS NULL AND @vcAdresse IS NULL
        THROW 51544, 'Aucune modification demandee.', 1;

    DECLARE @resultatVerrou INT;
    DECLARE @vcRessourceVerrou NVARCHAR(255);

    DECLARE @Resultat TABLE
    (
        boutiqueId INT,
        entrepriseId INT,
        typeBoutiqueId INT,
        vcCodeTypeBoutique VARCHAR(35),
        vcTypeBoutique NVARCHAR(100),
        vcCodeBoutique VARCHAR(20),
        vcNomBoutique VARCHAR(60),
        vcAdresse VARCHAR(150),
        userId INT,
        btActif BIT,
        dtCreation DATETIME2(0),
        dtLastUpdate DATETIME2(0)
    );

    BEGIN TRY

        BEGIN TRANSACTION;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51545,
                'Demandeur introuvable ou desactive.', 1;

        IF EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS ug
                WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = ug.roleId
            WHERE ug.utilisateurId = @demandeurId
              AND ug.btActif = 1
              AND ug.dtFin IS NULL
              AND ug.dtAttribution <= SYSUTCDATETIME()
              AND r.btActif = 1
              AND r.btPlateforme = 1
        )
            THROW 51546,
                'Modification non autorisee.', 1;

        IF
        (
            SELECT COUNT_BIG(*)
            FROM dbo.tblUtilisateurEntreprise
                WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
              AND dtFin IS NULL
        ) <> 1
            THROW 51547,
                'Affectations entreprise incoherentes.', 1;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateurEntreprise AS ue
                WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = ue.roleId
            WHERE ue.utilisateurId = @demandeurId
              AND ue.entrepriseId = @entrepriseId
              AND ue.btActif = 1
              AND ue.dtFin IS NULL
              AND ue.dtAttribution <= SYSUTCDATETIME()
              AND r.btActif = 1
              AND r.btPlateforme = 0
              AND r.vcCode = 'ADMIN'
              AND
              (
                  r.entrepriseId IS NULL
                  OR r.entrepriseId = @entrepriseId
              )
        )
            THROW 51548,
                'Modification non autorisee.', 1;

        SET @vcRessourceVerrou =
            CONCAT(N'GestionBoutiquesV3:', @entrepriseId);

        EXEC @resultatVerrou = sys.sp_getapplock
            @Resource = @vcRessourceVerrou,
            @LockMode = 'Exclusive',
            @LockOwner = 'Transaction',
            @LockTimeout = 10000;

        IF @resultatVerrou < 0
            THROW 51549,
                'Operation boutique deja en cours.', 1;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblEntreprise
                WITH (UPDLOCK, HOLDLOCK)
            WHERE entrepriseId = @entrepriseId
              AND btActif = 1
        )
            THROW 51550,
                'Entreprise inaccessible ou desactivee.', 1;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblBoutique
                WITH (UPDLOCK, HOLDLOCK)
            WHERE boutiqueId = @boutiqueId
              AND entrepriseId = @entrepriseId
        )
            THROW 51551,
                'Boutique introuvable ou inaccessible.', 1;

        UPDATE dbo.tblBoutique

        SET

            vcNomBoutique =
                CASE
                    WHEN @vcNomBoutique IS NULL
                    THEN vcNomBoutique
                    ELSE LTRIM(RTRIM(@vcNomBoutique))
                END,

            vcAdresse =
                CASE
                    WHEN @vcAdresse IS NULL
                    THEN vcAdresse
                    ELSE NULLIF(
                        LTRIM(RTRIM(@vcAdresse)), ''
                    )
                END,

            dtLastUpdate = SYSUTCDATETIME()

        WHERE boutiqueId = @boutiqueId
          AND entrepriseId = @entrepriseId;

        INSERT INTO @Resultat

        SELECT
            b.boutiqueId,
            b.entrepriseId,
            b.typeBoutiqueId,
            t.vcCode,
            t.vcLibelle,
            b.vcCodeBoutique,
            b.vcNomBoutique,
            b.vcAdresse,
            b.userId,
            b.btActif,
            b.dtCreation,
            b.dtLastUpdate

        FROM dbo.tblBoutique AS b

        INNER JOIN dbo.vwTypeBoutique AS t
            ON t.typeBoutiqueId = b.typeBoutiqueId

        WHERE b.boutiqueId = @boutiqueId
          AND b.entrepriseId = @entrepriseId;

        COMMIT TRANSACTION;

        SELECT * FROM @Resultat;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;

END;
GO


/* ============================================================
   P05 : DESACTIVATION / REACTIVATION

   Aucun DELETE.
   Aucun changement des affectations.
   Aucune suppression des donnees historiques.
   ============================================================ */

CREATE OR ALTER PROCEDURE dbo.uspModifierStatutBoutique

    @demandeurId INT,
    @entrepriseId INT,
    @boutiqueId INT,
    @btActif BIT

AS
BEGIN

    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51560, 'Demandeur invalide.', 1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51561, 'Entreprise invalide.', 1;

    IF @boutiqueId IS NULL OR @boutiqueId <= 0
        THROW 51562, 'Boutique invalide.', 1;

    IF @btActif IS NULL
        THROW 51563, 'Statut obligatoire.', 1;

    DECLARE @btAncienStatut BIT;
    DECLARE @btModification BIT = 0;
    DECLARE @typeBoutiqueId INT;
    DECLARE @vcCodeTypeBoutique VARCHAR(35);
    DECLARE @btTypeActif BIT;
    DECLARE @resultatVerrou INT;
    DECLARE @vcRessourceVerrou NVARCHAR(255);

    BEGIN TRY

        BEGIN TRANSACTION;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51564,
                'Demandeur introuvable ou desactive.', 1;

        IF EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS ug
                WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = ug.roleId
            WHERE ug.utilisateurId = @demandeurId
              AND ug.btActif = 1
              AND ug.dtFin IS NULL
              AND ug.dtAttribution <= SYSUTCDATETIME()
              AND r.btActif = 1
              AND r.btPlateforme = 1
        )
            THROW 51565,
                'Modification de statut non autorisee.', 1;

        IF
        (
            SELECT COUNT_BIG(*)
            FROM dbo.tblUtilisateurEntreprise
                WITH (HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
              AND dtFin IS NULL
        ) <> 1
            THROW 51566,
                'Affectations entreprise incoherentes.', 1;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblUtilisateurEntreprise AS ue
                WITH (HOLDLOCK)
            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = ue.roleId
            WHERE ue.utilisateurId = @demandeurId
              AND ue.entrepriseId = @entrepriseId
              AND ue.btActif = 1
              AND ue.dtFin IS NULL
              AND ue.dtAttribution <= SYSUTCDATETIME()
              AND r.btActif = 1
              AND r.btPlateforme = 0
              AND r.vcCode = 'ADMIN'
              AND
              (
                  r.entrepriseId IS NULL
                  OR r.entrepriseId = @entrepriseId
              )
        )
            THROW 51567,
                'Modification de statut non autorisee.', 1;

        SET @vcRessourceVerrou =
            CONCAT(N'GestionBoutiquesV3:', @entrepriseId);

        EXEC @resultatVerrou = sys.sp_getapplock
            @Resource = @vcRessourceVerrou,
            @LockMode = 'Exclusive',
            @LockOwner = 'Transaction',
            @LockTimeout = 10000;

        IF @resultatVerrou < 0
            THROW 51568,
                'Operation boutique deja en cours.', 1;

        IF NOT EXISTS
        (
            SELECT 1
            FROM dbo.tblEntreprise
                WITH (UPDLOCK, HOLDLOCK)
            WHERE entrepriseId = @entrepriseId
              AND btActif = 1
        )
            THROW 51569,
                'Entreprise inaccessible ou desactivee.', 1;

        /* Recuperation du statut actuel */

        SELECT
            @btAncienStatut = btActif,
            @typeBoutiqueId = typeBoutiqueId

        FROM dbo.tblBoutique
            WITH (UPDLOCK, HOLDLOCK)

        WHERE boutiqueId = @boutiqueId
          AND entrepriseId = @entrepriseId;

        IF @btAncienStatut IS NULL
            THROW 51570,
                'Boutique introuvable ou inaccessible.', 1;

        SELECT
            @vcCodeTypeBoutique = vcCode,
            @btTypeActif = btActif

        FROM dbo.vwTypeBoutique WITH (HOLDLOCK)

        WHERE typeBoutiqueId = @typeBoutiqueId;

        /* Operation idempotente */

        IF @btAncienStatut <> @btActif
        BEGIN

            /* ================================================
               DESACTIVATION
               ================================================ */

            IF @btActif = 0
            BEGIN

                /* Interdiction si session ouverte */

                IF EXISTS
                (
                    SELECT 1

                    FROM dbo.tblSessionCaisse AS sc
                        WITH (UPDLOCK, HOLDLOCK)

                    INNER JOIN dbo.tblCaisse AS c
                        WITH (HOLDLOCK)
                        ON c.caisseId = sc.caisseId

                    WHERE c.boutiqueId = @boutiqueId
                      AND sc.dtFermeture IS NULL
                )
                    THROW 51571,
                        'Une session de caisse est encore ouverte.',
                        1;

            END;

            /* ================================================
               REACTIVATION
               ================================================ */

            IF @btActif = 1
            BEGIN

                IF @vcCodeTypeBoutique IS NULL
                   OR @btTypeActif <> 1
                   OR @vcCodeTypeBoutique NOT IN
                   (
                       'MAGASIN_PRINCIPAL',
                       'SECONDAIRE'
                   )
                    THROW 51572,
                        'Type de boutique indisponible.', 1;

                IF @vcCodeTypeBoutique = 'MAGASIN_PRINCIPAL'
                   AND EXISTS
                   (
                       SELECT 1

                       FROM dbo.tblBoutique AS b
                           WITH (UPDLOCK, HOLDLOCK)

                       INNER JOIN dbo.vwTypeBoutique AS t
                           ON t.typeBoutiqueId = b.typeBoutiqueId

                       WHERE b.entrepriseId = @entrepriseId
                         AND b.boutiqueId <> @boutiqueId
                         AND b.btActif = 1
                         AND t.vcCode = 'MAGASIN_PRINCIPAL'
                   )
                    THROW 51573,
                        'Une autre boutique principale est active.',
                        1;

            END;

            /* Modification logique uniquement */

            UPDATE dbo.tblBoutique

            SET
                btActif = @btActif,
                dtLastUpdate = SYSUTCDATETIME()

            WHERE boutiqueId = @boutiqueId
              AND entrepriseId = @entrepriseId;

            SET @btModification = 1;

        END;

        COMMIT TRANSACTION;

        /* Resultat */

        SELECT

            @boutiqueId AS boutiqueId,
            @entrepriseId AS entrepriseId,
            @btAncienStatut AS btAncienStatut,
            @btActif AS btActif,
            @btModification AS btModification,
            CAST(1 AS BIT) AS btSucces,

            CASE

                WHEN @btModification = 0
                     AND @btActif = 1
                    THEN N'Boutique deja active.'

                WHEN @btModification = 0
                     AND @btActif = 0
                    THEN N'Boutique deja desactivee.'

                WHEN @btActif = 1
                    THEN N'Boutique reactivee avec succes.'

                ELSE
                    N'Boutique desactivee avec succes.'

            END AS vcMessage;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;

END;
GO


/* ============================================================
   VERIFICATION DE L'INSTALLATION
   ============================================================ */

SELECT
    name AS NomProcedure,
    create_date AS DateCreation,
    modify_date AS DerniereModification

FROM sys.procedures

WHERE SCHEMA_NAME(schema_id) = 'dbo'

AND name IN
(
    'uspCreerBoutique',
    'uspListerBoutiquesEntreprise',
    'uspObtenirBoutiqueParId',
    'uspModifierBoutique',
    'uspModifierStatutBoutique'
)

ORDER BY name;
GO

IF
(
    SELECT COUNT(*)
    FROM sys.procedures
    WHERE SCHEMA_NAME(schema_id) = 'dbo'
      AND name IN
      (
          'uspCreerBoutique',
          'uspListerBoutiquesEntreprise',
          'uspObtenirBoutiqueParId',
          'uspModifierBoutique',
          'uspModifierStatutBoutique'
      )
) <> 5

    THROW 51599,
        'Installation incomplete du module boutiques.', 1;

PRINT '============================================';
PRINT 'MODULE 07 : CINQ PROCEDURES PRESENTES';
PRINT 'Verifier les messages et effectuer les tests.';
PRINT '============================================';
GO
