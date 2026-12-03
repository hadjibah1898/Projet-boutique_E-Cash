USE [GestionsBoutiquesV3]
GO
/****** Objet : StoredProcedure [dbo].[uspActualiserDerniereConnexion] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE PROCEDURE [dbo].[uspActualiserDerniereConnexion]
    @utilisateurId INT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF @utilisateurId IS NULL
       OR @utilisateurId <= 0
    BEGIN
        THROW 51002,
            N'Identifiant utilisateur invalide.',
            1;
    END;

    UPDATE dbo.tblUtilisateur
    SET
        dtDerniereConnexion = SYSUTCDATETIME(),
        dtLastUpdate = SYSUTCDATETIME()
    WHERE utilisateurId = @utilisateurId
      AND btActif = 1;

    SELECT @@ROWCOUNT AS lignesAffectees;
END;

GO
/****** Objet : StoredProcedure [dbo].[uspAmorcerSuperAdmin] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

/* --- 6. Amorcage du premier super admin -------------------------------- */
/* Texte extrait du schema complet, section 20bis : les deux livrables
   portent donc rigoureusement la meme procedure.

   APPEL, une seule fois, par un compte db_owner :

       DECLARE @id INT;
       EXEC dbo.uspAmorcerSuperAdmin
            @vcNom            = 'Diallo',
            @vcPrenom         = 'Mamadou',
            @vcEmail          = 'admin@votre-domaine.com',
            @vcMotDePasseHash = '<empreinte produite par l''API>',
            @utilisateurId    = @id OUTPUT; */

CREATE   PROCEDURE [dbo].[uspAmorcerSuperAdmin]
    @vcNom            VARCHAR(50),
    @vcPrenom         VARCHAR(50),
    @vcMotDePasseHash VARCHAR(255),
    @vcEmail          VARCHAR(100) = NULL,   -- email OU téléphone, au moins un
    @vcTelephone      VARCHAR(20)  = NULL,
    @utilisateurId    INT          = NULL OUTPUT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    /* ----- 1. Contrôles d'appel ----------------------------------------- */
    IF @vcEmail IS NULL AND @vcTelephone IS NULL
    BEGIN
        RAISERROR(N'uspAmorcerSuperAdmin : fournissez un email ou un telephone, c''est l''identifiant de connexion (CK_tblUtilisateur_LoginIdentifier).', 16, 1);
        RETURN;
    END;

    -- Un mot de passe en clair passerait inaperçu : aucune empreinte moderne
    -- ne fait moins de 20 caractères.
    IF @vcMotDePasseHash IS NULL OR LEN(@vcMotDePasseHash) < 20
    BEGIN
        RAISERROR(N'uspAmorcerSuperAdmin : @vcMotDePasseHash doit etre une EMPREINTE produite par l''API (BCrypt, Argon2...), pas un mot de passe en clair.', 16, 1);
        RETURN;
    END;

    DECLARE @roleId INT = (
        SELECT roleId FROM dbo.tblRefRole
        WHERE vcCode = 'SUPER_ADMIN' AND entrepriseId IS NULL AND btPlateforme = 1
    );

    IF @roleId IS NULL
    BEGIN
        RAISERROR(N'uspAmorcerSuperAdmin : le role de plateforme SUPER_ADMIN est absent de tblRefRole. Le seeding de la section 13 n''a pas ete execute.', 16, 1);
        RETURN;
    END;

    -- Deux identifiants qui désignent deux comptes différents : on ne devine
    -- pas lequel habiliter.
    IF @vcEmail IS NOT NULL AND @vcTelephone IS NOT NULL
       AND (SELECT COUNT(*) FROM dbo.tblUtilisateur
            WHERE vcEmail = @vcEmail OR vcTelephone = @vcTelephone) > 1
    BEGIN
        RAISERROR(N'uspAmorcerSuperAdmin : cet email et ce telephone appartiennent a deux comptes distincts. Appelez la procedure avec un seul des deux.', 16, 1);
        RETURN;
    END;

    BEGIN TRY
        BEGIN TRANSACTION;

        /* ----- 2. Le compte : réutilisé s'il existe, créé sinon ---------- */
        SELECT @utilisateurId = utilisateurId
        FROM dbo.tblUtilisateur
        WHERE (@vcEmail     IS NOT NULL AND vcEmail     = @vcEmail)
           OR (@vcTelephone IS NOT NULL AND vcTelephone = @vcTelephone);

        IF @utilisateurId IS NULL
        BEGIN
            INSERT dbo.tblUtilisateur (vcNom, vcPrenom, vcEmail, vcTelephone, vcMotDePasseHash)
            VALUES (@vcNom, @vcPrenom, @vcEmail, @vcTelephone, @vcMotDePasseHash);

            SET @utilisateurId = CAST(SCOPE_IDENTITY() AS INT);
        END;

        /* ----- 3. L'habilitation de plateforme --------------------------- */
        IF NOT EXISTS (SELECT 1 FROM dbo.tblUtilisateurRoleGlobal
                       WHERE utilisateurId = @utilisateurId
                         AND roleId        = @roleId
                         AND btActif       = 1)
            INSERT dbo.tblUtilisateurRoleGlobal (utilisateurId, roleId, attribueParUserId)
            VALUES (@utilisateurId, @roleId, NULL);

        COMMIT TRANSACTION;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;

    /* ----- 4. Compte rendu ---------------------------------------------- */
    SELECT @utilisateurId AS utilisateurId,
           (SELECT COUNT(*) FROM dbo.tblUtilisateurRoleGlobal
            WHERE roleId = @roleId AND btActif = 1) AS iSuperAdminsActifs;
END;

GO
/****** Objet : StoredProcedure [dbo].[uspCreerCaissier] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspCreerCaissier]
    @demandeurId INT,
    @boutiqueId INT,
    @vcNom VARCHAR(50),
    @vcPrenom VARCHAR(50),
    @vcMotDePasseHash VARCHAR(255),
    @vcEmail VARCHAR(100) = NULL,
    @vcTelephone VARCHAR(20) = NULL,
    @vcAdresse VARCHAR(150) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0);

    DECLARE @utilisateurId INT;
    DECLARE @entrepriseId INT;
    DECLARE @entrepriseDemandeurId INT;

    DECLARE @roleCaissierId INT;
    DECLARE @vcCodeRoleDemandeur VARCHAR(20);

    DECLARE @utilisateurEntrepriseId BIGINT;
    DECLARE @utilisateurBoutiqueId INT;

    /* =====================================================
       1. NETTOYAGE DES PARAMETRES
       ===================================================== */

    SET @vcNom =
        NULLIF(LTRIM(RTRIM(@vcNom)), '');

    SET @vcPrenom =
        NULLIF(LTRIM(RTRIM(@vcPrenom)), '');

    SET @vcEmail =
        NULLIF(LOWER(LTRIM(RTRIM(@vcEmail))), '');

    SET @vcTelephone =
        NULLIF(LTRIM(RTRIM(@vcTelephone)), '');

    SET @vcAdresse =
        NULLIF(LTRIM(RTRIM(@vcAdresse)), '');

    /* =====================================================
       2. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51160,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @boutiqueId IS NULL OR @boutiqueId <= 0
        THROW 51161,
            N'L''identifiant de la boutique est obligatoire.',
            1;

    IF @vcNom IS NULL
        THROW 51162,
            N'Le nom du caissier est obligatoire.',
            1;

    IF @vcPrenom IS NULL
        THROW 51163,
            N'Le prénom du caissier est obligatoire.',
            1;

    IF @vcEmail IS NULL AND @vcTelephone IS NULL
        THROW 51164,
            N'Un email ou un téléphone est obligatoire.',
            1;

    IF @vcMotDePasseHash IS NULL
       OR LEN(@vcMotDePasseHash) <> 60
       OR LEFT(@vcMotDePasseHash, 4)
          NOT IN ('$2a$', '$2b$', '$2y$')
        THROW 51165,
            N'Une empreinte bcrypt valide est obligatoire.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* =================================================
           3. VERIFICATION DU DEMANDEUR
           ================================================= */

        IF NOT EXISTS (
            SELECT 1

            FROM dbo.tblUtilisateur
                WITH (UPDLOCK, HOLDLOCK)

            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51166,
                N'Le demandeur est introuvable ou désactivé.',
                1;

        /* =================================================
           4. VERIFICATION DES AFFECTATIONS DU DEMANDEUR

           Un utilisateur ordinaire ne peut appartenir
           qu'à une seule entreprise active.
           ================================================= */

        IF (
            SELECT COUNT(*)

            FROM dbo.tblUtilisateurEntreprise
                WITH (UPDLOCK, HOLDLOCK)

            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        ) > 1
            THROW 51167,
                N'Le demandeur possède plusieurs affectations actives.',
                1;

        /* =================================================
           5. RECUPERATION DU ROLE ET DE L'ENTREPRISE
              DU DEMANDEUR
           ================================================= */

        SELECT
            @entrepriseDemandeurId = ue.entrepriseId,
            @vcCodeRoleDemandeur = r.vcCode

        FROM dbo.tblUtilisateurEntreprise AS ue
            WITH (HOLDLOCK)

        INNER JOIN dbo.tblRefRole AS r
            WITH (HOLDLOCK)
            ON r.roleId = ue.roleId

        INNER JOIN dbo.tblEntreprise AS e
            WITH (HOLDLOCK)
            ON e.entrepriseId = ue.entrepriseId

        WHERE ue.utilisateurId = @demandeurId

          AND ue.btActif = 1
          AND ue.dtFin IS NULL
          AND ue.dtAttribution <= @dtMaintenant

          AND r.btActif = 1
          AND r.btPlateforme = 0

          AND (
                r.entrepriseId IS NULL
                OR r.entrepriseId = ue.entrepriseId
          )

          AND e.btActif = 1;

        /* =================================================
           6. VERIFICATION DES DROITS

           Seuls ADMIN et MANAGER peuvent créer
           un caissier.
           ================================================= */

        IF @vcCodeRoleDemandeur IS NULL
           OR @vcCodeRoleDemandeur NOT IN (
                'ADMIN',
                'MANAGER'
           )
            THROW 51168,
                N'Seul un ADMIN ou un MANAGER actif peut créer un caissier.',
                1;

        /* =================================================
           7. RECUPERATION DE L'ENTREPRISE DE LA BOUTIQUE

           L'entreprise est déterminée directement
           par SQL Server.
           ================================================= */

        SELECT
            @entrepriseId = entrepriseId

        FROM dbo.tblBoutique
            WITH (HOLDLOCK)

        WHERE boutiqueId = @boutiqueId
          AND btActif = 1;

        IF @entrepriseId IS NULL
            THROW 51169,
                N'La boutique est introuvable ou désactivée.',
                1;

        /* =================================================
           8. SEPARATION DES ENTREPRISES
           ================================================= */

        IF @entrepriseId <> @entrepriseDemandeurId
            THROW 51170,
                N'Vous ne pouvez pas créer un caissier dans une autre entreprise.',
                1;

        /* =================================================
           9. VERIFICATION DES DROITS DU MANAGER

           Le MANAGER doit être affecté à la boutique.

           L'ADMIN peut créer un caissier dans toutes
           les boutiques actives de son entreprise.
           ================================================= */

        IF @vcCodeRoleDemandeur = 'MANAGER'
        BEGIN

            IF NOT EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurBoutique
                    WITH (HOLDLOCK)

                WHERE utilisateurId = @demandeurId
                  AND boutiqueId = @boutiqueId

                  AND btActif = 1
                  AND dtFin IS NULL
                  AND dtDebut <= @dtMaintenant
            )
                THROW 51171,
                    N'Vous ne gérez pas cette boutique.',
                    1;

        END;

        /* =================================================
           10. RECUPERATION DU ROLE CAISSIER
           ================================================= */

        SELECT
            @roleCaissierId = roleId

        FROM dbo.tblRefRole
            WITH (HOLDLOCK)

        WHERE vcCode = 'CAISSIER'
          AND entrepriseId IS NULL
          AND btPlateforme = 0
          AND btActif = 1;

        IF @roleCaissierId IS NULL
            THROW 51172,
                N'Le rôle CAISSIER est introuvable ou désactivé.',
                1;

        /* =================================================
           11. VERIFICATION DE L'UNICITE DU COMPTE
           ================================================= */

        IF @vcEmail IS NOT NULL
           AND EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateur

                WHERE vcEmail = @vcEmail
           )
            THROW 51173,
                N'Cette adresse email est déjà utilisée.',
                1;

        IF @vcTelephone IS NOT NULL
           AND EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateur

                WHERE vcTelephone = @vcTelephone
           )
            THROW 51174,
                N'Ce numéro de téléphone est déjà utilisé.',
                1;

        /* =================================================
           12. CREATION DU COMPTE CAISSIER

           Activation immédiate du compte.
           Aucun changement obligatoire de mot de passe.
           ================================================= */

        INSERT INTO dbo.tblUtilisateur (
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcMotDePasseHash,
            vcAdresse,
            btActif
        )
        VALUES (
            @vcNom,
            @vcPrenom,
            @vcEmail,
            @vcTelephone,
            @vcMotDePasseHash,
            @vcAdresse,
            1
        );

        SET @utilisateurId =
            CAST(SCOPE_IDENTITY() AS INT);

        /* =================================================
           13. RATTACHEMENT A L'ENTREPRISE

           Attribution du rôle CAISSIER.
           ================================================= */

        INSERT INTO dbo.tblUtilisateurEntreprise (
            utilisateurId,
            entrepriseId,
            roleId,
            userId,
            dtAttribution,
            dtFin,
            btActif
        )
        VALUES (
            @utilisateurId,
            @entrepriseId,
            @roleCaissierId,
            @demandeurId,
            @dtMaintenant,
            NULL,
            1
        );

        SET @utilisateurEntrepriseId =
            CAST(SCOPE_IDENTITY() AS BIGINT);

        /* =================================================
           14. AFFECTATION AUTOMATIQUE A LA BOUTIQUE
           ================================================= */

        INSERT INTO dbo.tblUtilisateurBoutique (
            utilisateurId,
            boutiqueId,
            attribueParUserId,
            dtDebut,
            dtFin,
            btActif
        )
        VALUES (
            @utilisateurId,
            @boutiqueId,
            @demandeurId,
            @dtMaintenant,
            NULL,
            1
        );

        SET @utilisateurBoutiqueId =
            CAST(SCOPE_IDENTITY() AS INT);

        /* =================================================
           15. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           16. RETOUR DU CAISSIER CREE

           Aucun mot de passe ni hash retourné.
           ================================================= */

        SELECT
            u.utilisateurId,
            u.vcNom,
            u.vcPrenom,
            u.vcEmail,
            u.vcTelephone,
            u.vcAdresse,
            u.btActif,
            u.dtDerniereConnexion,
            u.dtCreation,
            u.dtLastUpdate,

            ue.utilisateurEntrepriseId,
            ue.entrepriseId,

            e.vcNomEntreprise,

            r.roleId,
            r.vcCode AS vcCodeRole,
            r.vcRole,

            ub.utilisateurBoutiqueId,
            ub.boutiqueId,

            b.vcNomBoutique,
            b.vcCodeBoutique,

            ub.attribueParUserId,
            ub.dtDebut,

            CAST(0 AS BIT) AS estEditeur

        FROM dbo.tblUtilisateur AS u

        INNER JOIN dbo.tblUtilisateurEntreprise AS ue
            ON ue.utilisateurId = u.utilisateurId
           AND ue.utilisateurEntrepriseId =
               @utilisateurEntrepriseId

        INNER JOIN dbo.tblEntreprise AS e
            ON e.entrepriseId = ue.entrepriseId

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = ue.roleId

        INNER JOIN dbo.tblUtilisateurBoutique AS ub
            ON ub.utilisateurId = u.utilisateurId
           AND ub.utilisateurBoutiqueId =
               @utilisateurBoutiqueId

        INNER JOIN dbo.tblBoutique AS b
            ON b.boutiqueId = ub.boutiqueId
           AND b.entrepriseId = ue.entrepriseId

        WHERE u.utilisateurId = @utilisateurId;

    END TRY

    BEGIN CATCH

        /* Annulation de toutes les opérations
           si une erreur survient. */

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        /* Protection contre les doublons concurrents */

        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 51175,
                N'Un utilisateur ou une affectation similaire existe déjà.',
                1;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspCreerGerant] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspCreerGerant]
    @demandeurId INT,
    @entrepriseId INT,
    @boutiqueId INT,
    @vcNom VARCHAR(50),
    @vcPrenom VARCHAR(50),
    @vcMotDePasseHash VARCHAR(255),
    @vcEmail VARCHAR(100) = NULL,
    @vcTelephone VARCHAR(20) = NULL,
    @vcAdresse VARCHAR(150) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0);

    DECLARE @utilisateurId INT;
    DECLARE @roleGerantId INT;
    DECLARE @utilisateurEntrepriseId BIGINT;
    DECLARE @utilisateurBoutiqueId INT;

    /* =====================================================
       1. NETTOYAGE DES PARAMETRES
       ===================================================== */

    SET @vcNom =
        NULLIF(LTRIM(RTRIM(@vcNom)), '');

    SET @vcPrenom =
        NULLIF(LTRIM(RTRIM(@vcPrenom)), '');

    SET @vcEmail =
        NULLIF(LOWER(LTRIM(RTRIM(@vcEmail))), '');

    SET @vcTelephone =
        NULLIF(LTRIM(RTRIM(@vcTelephone)), '');

    SET @vcAdresse =
        NULLIF(LTRIM(RTRIM(@vcAdresse)), '');

    /* =====================================================
       2. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51140,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51141,
            N'L''identifiant de l''entreprise est obligatoire.',
            1;

    IF @boutiqueId IS NULL OR @boutiqueId <= 0
        THROW 51142,
            N'L''identifiant de la boutique est obligatoire.',
            1;

    IF @vcNom IS NULL
        THROW 51143,
            N'Le nom du gérant est obligatoire.',
            1;

    IF @vcPrenom IS NULL
        THROW 51144,
            N'Le prénom du gérant est obligatoire.',
            1;

    IF @vcEmail IS NULL AND @vcTelephone IS NULL
        THROW 51145,
            N'Un email ou un téléphone est obligatoire.',
            1;

    IF @vcMotDePasseHash IS NULL
       OR LEN(@vcMotDePasseHash) <> 60
       OR LEFT(@vcMotDePasseHash, 4)
          NOT IN ('$2a$', '$2b$', '$2y$')
        THROW 51146,
            N'Une empreinte bcrypt valide est obligatoire.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* =================================================
           3. VERIFICATION DU DEMANDEUR
           ================================================= */

        IF NOT EXISTS (
            SELECT 1

            FROM dbo.tblUtilisateur
                WITH (UPDLOCK, HOLDLOCK)

            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51147,
                N'Le demandeur est introuvable ou désactivé.',
                1;

        /* =================================================
           4. VERIFICATION DE L'ENTREPRISE
           ================================================= */

        IF NOT EXISTS (
            SELECT 1

            FROM dbo.tblEntreprise
                WITH (HOLDLOCK)

            WHERE entrepriseId = @entrepriseId
              AND btActif = 1
        )
            THROW 51148,
                N'L''entreprise est introuvable ou désactivée.',
                1;

        /* =================================================
           5. VERIFICATION DES AFFECTATIONS DU DEMANDEUR

           Un utilisateur ordinaire appartient
           à une seule entreprise.
           ================================================= */

        IF (
            SELECT COUNT(*)

            FROM dbo.tblUtilisateurEntreprise
                WITH (UPDLOCK, HOLDLOCK)

            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        ) > 1
            THROW 51149,
                N'Le demandeur possède plusieurs affectations actives.',
                1;

        /* =================================================
           6. VERIFICATION DES DROITS ADMIN

           Le demandeur doit être ADMIN actif
           de l'entreprise concernée.
           ================================================= */

        IF NOT EXISTS (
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
              AND ue.dtAttribution <= @dtMaintenant

              AND r.vcCode = 'ADMIN'
              AND r.btActif = 1
              AND r.btPlateforme = 0

              AND (
                    r.entrepriseId IS NULL
                    OR r.entrepriseId = @entrepriseId
              )
        )
            THROW 51150,
                N'Seul un ADMIN actif de cette entreprise peut créer un gérant.',
                1;

        /* =================================================
           7. VERIFICATION DE LA BOUTIQUE

           La boutique doit être active et appartenir
           à la même entreprise.
           ================================================= */

        IF NOT EXISTS (
            SELECT 1

            FROM dbo.tblBoutique
                WITH (HOLDLOCK)

            WHERE boutiqueId = @boutiqueId
              AND entrepriseId = @entrepriseId
              AND btActif = 1
        )
            THROW 51151,
                N'La boutique est introuvable, désactivée ou appartient à une autre entreprise.',
                1;

        /* =================================================
           8. RECUPERATION DU ROLE MANAGER
           ================================================= */

        SELECT
            @roleGerantId = roleId

        FROM dbo.tblRefRole
            WITH (HOLDLOCK)

        WHERE vcCode = 'MANAGER'
          AND entrepriseId IS NULL
          AND btPlateforme = 0
          AND btActif = 1;

        IF @roleGerantId IS NULL
            THROW 51152,
                N'Le rôle MANAGER est introuvable ou désactivé.',
                1;

        /* =================================================
           9. VERIFICATION DE L'UNICITE DU COMPTE
           ================================================= */

        IF @vcEmail IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcEmail = @vcEmail
           )
            THROW 51153,
                N'Cette adresse email est déjà utilisée.',
                1;

        IF @vcTelephone IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcTelephone = @vcTelephone
           )
            THROW 51154,
                N'Ce numéro de téléphone est déjà utilisé.',
                1;

        /* =================================================
           10. CREATION DU COMPTE UTILISATEUR

           Le compte est immédiatement actif.
           Aucun changement obligatoire de mot de passe.
           ================================================= */

        INSERT INTO dbo.tblUtilisateur (
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcMotDePasseHash,
            vcAdresse,
            btActif
        )
        VALUES (
            @vcNom,
            @vcPrenom,
            @vcEmail,
            @vcTelephone,
            @vcMotDePasseHash,
            @vcAdresse,
            1
        );

        SET @utilisateurId =
            CAST(SCOPE_IDENTITY() AS INT);

        /* =================================================
           11. RATTACHEMENT A L'ENTREPRISE

           Attribution du rôle MANAGER.
           ================================================= */

        INSERT INTO dbo.tblUtilisateurEntreprise (
            utilisateurId,
            entrepriseId,
            roleId,
            userId,
            dtAttribution,
            dtFin,
            btActif
        )
        VALUES (
            @utilisateurId,
            @entrepriseId,
            @roleGerantId,
            @demandeurId,
            @dtMaintenant,
            NULL,
            1
        );

        SET @utilisateurEntrepriseId =
            CAST(SCOPE_IDENTITY() AS BIGINT);

        /* =================================================
           12. AFFECTATION A LA BOUTIQUE
           ================================================= */

        INSERT INTO dbo.tblUtilisateurBoutique (
            utilisateurId,
            boutiqueId,
            attribueParUserId,
            dtDebut,
            dtFin,
            btActif
        )
        VALUES (
            @utilisateurId,
            @boutiqueId,
            @demandeurId,
            @dtMaintenant,
            NULL,
            1
        );

        SET @utilisateurBoutiqueId =
            CAST(SCOPE_IDENTITY() AS INT);

        /* =================================================
           13. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           14. RETOUR DU GERANT CREE

           Aucun mot de passe ni hash retourné.
           ================================================= */

        SELECT
            u.utilisateurId,
            u.vcNom,
            u.vcPrenom,
            u.vcEmail,
            u.vcTelephone,
            u.vcAdresse,
            u.btActif,
            u.dtDerniereConnexion,
            u.dtCreation,
            u.dtLastUpdate,

            ue.utilisateurEntrepriseId,
            ue.entrepriseId,

            e.vcNomEntreprise,

            r.roleId,
            r.vcCode AS vcCodeRole,
            r.vcRole,

            ub.utilisateurBoutiqueId,
            ub.boutiqueId,

            b.vcNomBoutique,
            b.vcCodeBoutique,

            ub.attribueParUserId,
            ub.dtDebut,

            CAST(0 AS BIT) AS estEditeur

        FROM dbo.tblUtilisateur AS u

        INNER JOIN dbo.tblUtilisateurEntreprise AS ue
            ON ue.utilisateurId = u.utilisateurId
           AND ue.utilisateurEntrepriseId =
               @utilisateurEntrepriseId

        INNER JOIN dbo.tblEntreprise AS e
            ON e.entrepriseId = ue.entrepriseId

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = ue.roleId

        INNER JOIN dbo.tblUtilisateurBoutique AS ub
            ON ub.utilisateurId = u.utilisateurId
           AND ub.utilisateurBoutiqueId =
               @utilisateurBoutiqueId

        INNER JOIN dbo.tblBoutique AS b
            ON b.boutiqueId = ub.boutiqueId
           AND b.entrepriseId = ue.entrepriseId

        WHERE u.utilisateurId = @utilisateurId;

    END TRY

    BEGIN CATCH

        /* Annulation de toutes les insertions
           en cas d'échec. */

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        /* Protection contre les doublons concurrents */

        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 51155,
                N'Un utilisateur ou une affectation similaire existe déjà.',
                1;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspCreerUtilisateur] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspCreerUtilisateur]
    @vcNom VARCHAR(50),
    @vcPrenom VARCHAR(50),
    @vcMotDePasseHash VARCHAR(255),
    @vcEmail VARCHAR(100) = NULL,
    @vcTelephone VARCHAR(20) = NULL,
    @vcAdresse VARCHAR(150) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    /* 1. Nettoyage des paramètres */

    SET @vcNom =
        NULLIF(LTRIM(RTRIM(@vcNom)), '');

    SET @vcPrenom =
        NULLIF(LTRIM(RTRIM(@vcPrenom)), '');

    SET @vcEmail =
        NULLIF(LOWER(LTRIM(RTRIM(@vcEmail))), '');

    SET @vcTelephone =
        NULLIF(LTRIM(RTRIM(@vcTelephone)), '');

    SET @vcAdresse =
        NULLIF(LTRIM(RTRIM(@vcAdresse)), '');

    /* 2. Validation des informations */

    IF @vcNom IS NULL
        THROW 51010,
            N'Le nom est obligatoire.', 1;

    IF @vcPrenom IS NULL
        THROW 51011,
            N'Le prénom est obligatoire.', 1;

    IF @vcEmail IS NULL AND @vcTelephone IS NULL
        THROW 51012,
            N'Un email ou un téléphone est obligatoire.', 1;

    IF @vcMotDePasseHash IS NULL
       OR LEN(@vcMotDePasseHash) <> 60
       OR LEFT(@vcMotDePasseHash, 4)
          NOT IN ('$2a$', '$2b$', '$2y$')
        THROW 51013,
            N'Une empreinte bcrypt valide est obligatoire.', 1;

    BEGIN TRY

        /* 3. Vérification des doublons */

        IF @vcEmail IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcEmail = @vcEmail
           )
            THROW 51014,
                N'Cette adresse email est déjà utilisée.', 1;

        IF @vcTelephone IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcTelephone = @vcTelephone
           )
            THROW 51015,
                N'Ce numéro de téléphone est déjà utilisé.', 1;

        /* 4. Création de l'utilisateur */

        INSERT INTO dbo.tblUtilisateur (
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcMotDePasseHash,
            vcAdresse
        )
        VALUES (
            @vcNom,
            @vcPrenom,
            @vcEmail,
            @vcTelephone,
            @vcMotDePasseHash,
            @vcAdresse
        );

        DECLARE @utilisateurId INT =
            CAST(SCOPE_IDENTITY() AS INT);

        /* 5. Retour du profil sans le mot de passe */

        SELECT
            utilisateurId,
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcAdresse,
            btActif,
            dtDerniereConnexion,
            dtCreation,
            dtLastUpdate
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @utilisateurId;

    END TRY

    BEGIN CATCH

        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 51016,
                N'Cet email ou ce téléphone est déjà utilisé.', 1;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspDemanderInscriptionAdministrateur] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspDemanderInscriptionAdministrateur]
    @vcNom VARCHAR(50),
    @vcPrenom VARCHAR(50),
    @vcMotDePasseHash VARCHAR(255),
    @vcEmail VARCHAR(100) = NULL,
    @vcTelephone VARCHAR(20) = NULL,
    @entrepriseId INT = NULL,
    @vcNomEntrepriseDemandee VARCHAR(60) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @utilisateurId INT;
    DECLARE @inscriptionId INT;
    DECLARE @statutInscriptionId INT;

    /* =====================================================
       1. NETTOYAGE DES PARAMETRES
       ===================================================== */

    SET @vcNom =
        NULLIF(LTRIM(RTRIM(@vcNom)), '');

    SET @vcPrenom =
        NULLIF(LTRIM(RTRIM(@vcPrenom)), '');

    SET @vcEmail =
        NULLIF(LOWER(LTRIM(RTRIM(@vcEmail))), '');

    SET @vcTelephone =
        NULLIF(LTRIM(RTRIM(@vcTelephone)), '');

    SET @vcNomEntrepriseDemandee =
        NULLIF(
            LTRIM(RTRIM(@vcNomEntrepriseDemandee)),
            ''
        );

    /* =====================================================
       2. VALIDATION DES INFORMATIONS PERSONNELLES
       ===================================================== */

    IF @vcNom IS NULL
        THROW 51060,
            N'Le nom est obligatoire.',
            1;

    IF @vcPrenom IS NULL
        THROW 51061,
            N'Le prénom est obligatoire.',
            1;

    IF @vcEmail IS NULL AND @vcTelephone IS NULL
        THROW 51062,
            N'Un email ou un téléphone est obligatoire.',
            1;

    IF @vcMotDePasseHash IS NULL
       OR LEN(@vcMotDePasseHash) <> 60
       OR LEFT(@vcMotDePasseHash, 4)
          NOT IN ('$2a$', '$2b$', '$2y$')
        THROW 51063,
            N'Une empreinte bcrypt valide est obligatoire.',
            1;

    /* =====================================================
       3. VALIDATION DU TYPE D'INSCRIPTION

       Création OU rattachement à une entreprise.
       Jamais les deux simultanément.
       ===================================================== */

    IF @entrepriseId IS NULL
       AND @vcNomEntrepriseDemandee IS NULL
        THROW 51064,
            N'Veuillez renseigner une entreprise existante ou le nom de la nouvelle entreprise.',
            1;

    IF @entrepriseId IS NOT NULL
       AND @vcNomEntrepriseDemandee IS NOT NULL
        THROW 51065,
            N'La création et le rattachement à une entreprise sont incompatibles.',
            1;

    IF @entrepriseId IS NOT NULL
       AND @entrepriseId <= 0
        THROW 51066,
            N'L''identifiant de l''entreprise est invalide.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        /* =================================================
           4. RECUPERATION DU STATUT EN_ATTENTE

           Aucun identifiant numérique codé en dur.
           ================================================= */

        SELECT
            @statutInscriptionId = refValeurId

        FROM dbo.tblRefValeur

        WHERE vcDomaine = 'STATUT_INSCRIPTION'
          AND vcCode = 'EN_ATTENTE'
          AND btActif = 1;

        IF @statutInscriptionId IS NULL
            THROW 51067,
                N'Le statut EN_ATTENTE des inscriptions est introuvable.',
                1;

        /* =================================================
           5. VERIFICATION DE L'UNICITE DE L'UTILISATEUR
           ================================================= */

        IF @vcEmail IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcEmail = @vcEmail
           )
            THROW 51068,
                N'Cette adresse email est déjà utilisée.',
                1;

        IF @vcTelephone IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcTelephone = @vcTelephone
           )
            THROW 51069,
                N'Ce numéro de téléphone est déjà utilisé.',
                1;

        /* =================================================
           6. CAS D'UNE ENTREPRISE EXISTANTE
           ================================================= */

        IF @entrepriseId IS NOT NULL
        BEGIN

            IF NOT EXISTS (
                SELECT 1

                FROM dbo.tblEntreprise

                WHERE entrepriseId = @entrepriseId
                  AND btActif = 1
            )
                THROW 51070,
                    N'L''entreprise est introuvable ou désactivée.',
                    1;

        END;

        /* =================================================
           7. CAS D'UNE NOUVELLE ENTREPRISE
           ================================================= */

        IF @vcNomEntrepriseDemandee IS NOT NULL
        BEGIN

            /* Vérification des entreprises existantes */

            IF EXISTS (
                SELECT 1

                FROM dbo.tblEntreprise

                WHERE vcNomEntreprise =
                    @vcNomEntrepriseDemandee
            )
                THROW 51071,
                    N'Une entreprise porte déjà ce nom.',
                    1;

            /* Vérification des demandes en cours */

            IF EXISTS (
                SELECT 1

                FROM dbo.tblInscription

                WHERE vcNomEntrepriseDemandee =
                    @vcNomEntrepriseDemandee

                  AND traiteParUserId IS NULL
            )
                THROW 51072,
                    N'Une demande de création existe déjà pour cette entreprise.',
                    1;

        END;

        /* =================================================
           8. CREATION DU COMPTE UTILISATEUR

           Le compte reste désactivé tant que
           l'inscription n'est pas approuvée.
           ================================================= */

        INSERT INTO dbo.tblUtilisateur (
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcMotDePasseHash,
            btActif
        )
        VALUES (
            @vcNom,
            @vcPrenom,
            @vcEmail,
            @vcTelephone,
            @vcMotDePasseHash,
            0
        );

        SET @utilisateurId =
            CAST(SCOPE_IDENTITY() AS INT);

        /* =================================================
           9. ENREGISTREMENT DE LA DEMANDE
           ================================================= */

        INSERT INTO dbo.tblInscription (
            utilisateurId,
            entrepriseId,
            vcNomEntrepriseDemandee,
            statutInscriptionId,
            traiteParUserId,
            vcCommentaire
        )
        VALUES (
            @utilisateurId,
            @entrepriseId,
            @vcNomEntrepriseDemandee,
            @statutInscriptionId,
            NULL,
            NULL
        );

        SET @inscriptionId =
            CAST(SCOPE_IDENTITY() AS INT);

        /* =================================================
           10. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           11. RETOUR DE LA DEMANDE CREEE

           Aucune empreinte de mot de passe retournée.
           ================================================= */

        SELECT
            i.inscriptionId,
            i.utilisateurId,

            u.vcNom,
            u.vcPrenom,
            u.vcEmail,
            u.vcTelephone,
            u.btActif,

            i.entrepriseId,

            COALESCE(
                e.vcNomEntreprise,
                i.vcNomEntrepriseDemandee
            ) AS vcNomEntreprise,

            i.vcNomEntrepriseDemandee,

            i.statutInscriptionId,

            rv.vcCode AS vcCodeStatut,
            rv.vcLibelle AS vcStatut,

            i.dtCreation,
            i.traiteParUserId,
            i.vcCommentaire,

            CASE
                WHEN i.entrepriseId IS NULL
                THEN 'CREATION_ENTREPRISE'
                ELSE 'RATTACHEMENT_ENTREPRISE'
            END AS vcTypeInscription

        FROM dbo.tblInscription AS i

        INNER JOIN dbo.tblUtilisateur AS u
            ON u.utilisateurId = i.utilisateurId

        INNER JOIN dbo.tblRefValeur AS rv
            ON rv.refValeurId = i.statutInscriptionId
           AND rv.vcDomaine = 'STATUT_INSCRIPTION'

        LEFT JOIN dbo.tblEntreprise AS e
            ON e.entrepriseId = i.entrepriseId

        WHERE i.inscriptionId = @inscriptionId;

    END TRY

    BEGIN CATCH

        /* Annulation de toutes les opérations
           en cas d'échec. */

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        /* Protection contre les doublons concurrents */

        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 51073,
                N'Un utilisateur ou une demande similaire existe déjà.',
                1;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspInitialiserEntreprise] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

/* ===========================================================================
   20. PROCÉDURE D'INITIALISATION D'UNE ENTREPRISE

   Une entreprise fraîchement créée est inutilisable en l'état : deux jeux de
   données de référence lui manquent, et aucun seeding global ne peut les
   fournir puisqu'ils sont propres à chaque client.

     tblCategorieDepense     categorieDepenseId est NOT NULL sur tblDepense :
                             sans catégorie, aucune dépense ne peut être saisie.
     tblNumerotationDocument sans compteur, l'application n'a pas de quoi
                             générer vcNumeroVente, vcNumeroCommande, etc.

   À appeler juste après la création de l'entreprise — typiquement quand le
   SUPER_ADMIN approuve une inscription du parcours « création » (voir
   tblInscription, section 2.7).

   La procédure est idempotente : relancée, elle n'ajoute que ce qui manque.
   Elle ne crée ni boutique ni caisse, qui relèvent des choix de l'ADMIN.
=========================================================================== */

CREATE   PROCEDURE [dbo].[uspInitialiserEntreprise]
    @entrepriseId INT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    IF NOT EXISTS (SELECT 1 FROM dbo.tblEntreprise WHERE entrepriseId = @entrepriseId)
    BEGIN
        RAISERROR(N'uspInitialiserEntreprise : entreprise %d inconnue.', 16, 1, @entrepriseId);
        RETURN;
    END;

    BEGIN TRY
        BEGIN TRANSACTION;

        /* ----- Catégories de dépense par défaut ----- */
        INSERT dbo.tblCategorieDepense (entrepriseId, vcCodeCategorie, vcNomCategorie,
                                        btExigeJustification, btEstApprovisionnement)
        SELECT @entrepriseId, src.vcCode, src.vcNom, src.btExigeJustification, src.btEstAppro
        FROM (VALUES
            ('LOYER',       N'Loyer',            0, 0),
            ('ELECTRICITE', N'Électricité',      0, 0),
            ('EAU',         N'Eau',              0, 0),
            ('TRANSPORT',   N'Transport',        0, 0),
            ('SALAIRES',    N'Salaires',         0, 0),
            -- Marquée comme approvisionnement : l'application peut alors exiger
            -- le rattachement à un approvisionnement (tblDepense.approvisionnementId).
            ('ACHAT_STOCK', N'Achat de stock',   0, 1),
            -- Exige une justification circonstanciée : une dépense « Divers »
            -- sans explication est inexploitable en contrôle de gestion.
            ('DIVERS',      N'Divers',           1, 0)
        ) AS src (vcCode, vcNom, btExigeJustification, btEstAppro)
        WHERE NOT EXISTS (
            SELECT 1 FROM dbo.tblCategorieDepense c
            WHERE c.entrepriseId = @entrepriseId AND c.vcCodeCategorie = src.vcCode
        );

        /* ----- Compteurs de numérotation des pièces ----- */
        -- boutiqueId NULL = une seule séquence centrale par type de document
        -- et par entreprise. Pour numéroter par boutique, créez des lignes
        -- supplémentaires avec le boutiqueId voulu.
        INSERT dbo.tblNumerotationDocument (entrepriseId, boutiqueId, vcCodeDocument, vcPrefixe)
        SELECT @entrepriseId, NULL, src.vcCodeDocument, src.vcPrefixe
        FROM (VALUES
            ('VENTE',             'VTE'),
            ('APPROVISIONNEMENT', 'APP'),
            ('TRANSFERT',         'TRF'),
            ('INVENTAIRE',        'INV')
        ) AS src (vcCodeDocument, vcPrefixe)
        WHERE NOT EXISTS (
            SELECT 1 FROM dbo.tblNumerotationDocument n
            WHERE n.entrepriseId = @entrepriseId AND n.boutiqueId IS NULL
              AND n.vcCodeDocument = src.vcCodeDocument
        );

        COMMIT TRANSACTION;

        SELECT (SELECT COUNT(*) FROM dbo.tblCategorieDepense WHERE entrepriseId = @entrepriseId)
                   AS iCategoriesDepense,
               (SELECT COUNT(*) FROM dbo.tblNumerotationDocument WHERE entrepriseId = @entrepriseId)
                   AS iCompteursDocument;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;
GO
/****** Objet : StoredProcedure [dbo].[uspListerInscriptionsEnAttente] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspListerInscriptionsEnAttente]
    @demandeurId INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @dtMaintenant DATETIME2(0) =
        SYSUTCDATETIME();

    DECLARE @statutInscriptionId INT;

    /* =====================================================
       1. VALIDATION DU DEMANDEUR
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51080,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    /* =====================================================
       2. VERIFICATION DE L'HABILITATION SUPER_ADMIN

       Seul un SUPER_ADMIN actif peut consulter
       les demandes d'inscription de la plateforme.
       ===================================================== */

    IF NOT EXISTS (
        SELECT 1

        FROM dbo.tblUtilisateur AS u

        INNER JOIN dbo.tblUtilisateurRoleGlobal AS urg
            ON urg.utilisateurId = u.utilisateurId

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = urg.roleId

        WHERE u.utilisateurId = @demandeurId
          AND u.btActif = 1

          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant

          AND r.btActif = 1
          AND r.btPlateforme = 1
          AND r.entrepriseId IS NULL
          AND r.vcCode = 'SUPER_ADMIN'
    )
        THROW 51081,
            N'Accès refusé. Une habilitation SUPER_ADMIN active est obligatoire.',
            1;

    /* =====================================================
       3. RECUPERATION DU STATUT EN_ATTENTE
       ===================================================== */

    SELECT
        @statutInscriptionId = refValeurId

    FROM dbo.tblRefValeur

    WHERE vcDomaine = 'STATUT_INSCRIPTION'
      AND vcCode = 'EN_ATTENTE'
      AND btActif = 1;

    IF @statutInscriptionId IS NULL
        THROW 51082,
            N'Le statut EN_ATTENTE des inscriptions est introuvable.',
            1;

    /* =====================================================
       4. RECUPERATION DES DEMANDES EN ATTENTE

       Les deux types d'inscription sont pris en compte :
       - Création d'une nouvelle entreprise.
       - Rattachement à une entreprise existante.

       Aucun mot de passe ni hash n'est retourné.
       ===================================================== */

    SELECT
        /* Informations de la demande */

        i.inscriptionId,
        i.utilisateurId,
        i.entrepriseId,
        i.vcNomEntrepriseDemandee,
        i.statutInscriptionId,
        i.dtCreation,
        i.traiteParUserId,
        i.vcCommentaire,

        /* Informations du demandeur */

        u.vcNom,
        u.vcPrenom,
        u.vcEmail,
        u.vcTelephone,
        u.vcAdresse,
        u.btActif,

        /* Informations de l'entreprise */

        COALESCE(
            e.vcNomEntreprise,
            i.vcNomEntrepriseDemandee
        ) AS vcNomEntreprise,

        e.btActif AS btEntrepriseActive,

        /* Informations du statut */

        rv.vcCode AS vcCodeStatut,
        rv.vcLibelle AS vcStatut,

        /* Identification du type d'inscription */

        CASE
            WHEN i.entrepriseId IS NULL
                THEN 'CREATION_ENTREPRISE'

            ELSE 'RATTACHEMENT_ENTREPRISE'

        END AS vcTypeInscription

    FROM dbo.tblInscription AS i

    INNER JOIN dbo.tblUtilisateur AS u
        ON u.utilisateurId = i.utilisateurId

    INNER JOIN dbo.tblRefValeur AS rv
        ON rv.refValeurId = i.statutInscriptionId
       AND rv.vcDomaine = 'STATUT_INSCRIPTION'

    LEFT JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = i.entrepriseId

    WHERE i.statutInscriptionId = @statutInscriptionId
      AND i.traiteParUserId IS NULL

    /* Les demandes les plus anciennes en premier */

    ORDER BY
        i.dtCreation ASC,
        i.inscriptionId ASC;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspListerUtilisateurs] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspListerUtilisateurs]
    @demandeurId INT,
    @btActif BIT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0) =
        SYSUTCDATETIME();

    /* =====================================================
       1. VALIDATION DU DEMANDEUR
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
    BEGIN
        THROW 51020,
            N'L''identifiant du demandeur est obligatoire.',
            1;
    END;

    /* =====================================================
       2. VERIFICATION DE L'HABILITATION GLOBALE

       Seul un SUPER_ADMIN actif peut consulter
       l'ensemble des utilisateurs de la plateforme.
       ===================================================== */

    IF NOT EXISTS (
        SELECT 1

        FROM dbo.tblUtilisateur AS u

        INNER JOIN dbo.tblUtilisateurRoleGlobal AS urg
            ON urg.utilisateurId = u.utilisateurId

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = urg.roleId

        WHERE u.utilisateurId = @demandeurId
          AND u.btActif = 1
          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant
          AND r.btActif = 1
          AND r.btPlateforme = 1
          AND r.entrepriseId IS NULL
          AND r.vcCode = 'SUPER_ADMIN'
    )
    BEGIN
        THROW 51021,
            N'Accès refusé. Une habilitation SUPER_ADMIN active est obligatoire.',
            1;
    END;

    /* =====================================================
       3. RECUPERATION DES UTILISATEURS

       LEFT JOIN permet de conserver les utilisateurs
       qui ne possèdent aucune affectation.
       ===================================================== */

    SELECT
        u.utilisateurId,
        u.vcNom,
        u.vcPrenom,
        u.vcEmail,
        u.vcTelephone,
        u.vcAdresse,
        u.btActif,
        u.dtDerniereConnexion,
        u.dtCreation,
        u.dtLastUpdate,

        ue.utilisateurEntrepriseId,
        ue.entrepriseId,
        e.vcNomEntreprise,
        e.btActif AS btEntrepriseActive,

        re.roleId AS roleEntrepriseId,
        re.vcCode AS vcCodeRoleEntreprise,
        re.vcRole AS vcRoleEntreprise,

        rg.roleId AS roleGlobalId,
        rg.vcCode AS vcCodeRoleGlobal,
        rg.vcRole AS vcRoleGlobal,

        COALESCE(
            rg.roleId,
            re.roleId
        ) AS roleId,

        COALESCE(
            rg.vcCode,
            re.vcCode
        ) AS vcCodeRole,

        COALESCE(
            rg.vcRole,
            re.vcRole
        ) AS vcRole,

        CAST(
            CASE
                WHEN rg.vcCode = 'SUPER_ADMIN'
                THEN 1
                ELSE 0
            END AS BIT
        ) AS estEditeur

    FROM dbo.tblUtilisateur AS u

    /* Affectation à une entreprise */

    LEFT JOIN dbo.tblUtilisateurEntreprise AS ue
        ON ue.utilisateurId = u.utilisateurId
       AND ue.btActif = 1
       AND ue.dtFin IS NULL
       AND ue.dtAttribution <= @dtMaintenant

    LEFT JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    /* Rôle d'entreprise */

    LEFT JOIN dbo.tblRefRole AS re
        ON re.roleId = ue.roleId
       AND re.btPlateforme = 0
       AND re.btActif = 1
       AND (
           re.entrepriseId IS NULL
           OR re.entrepriseId = ue.entrepriseId
       )

    /* Affectation globale */

    LEFT JOIN dbo.tblUtilisateurRoleGlobal AS urg
        ON urg.utilisateurId = u.utilisateurId
       AND urg.btActif = 1
       AND urg.dtFin IS NULL
       AND urg.dtAttribution <= @dtMaintenant

    /* Rôle de plateforme */

    LEFT JOIN dbo.tblRefRole AS rg
        ON rg.roleId = urg.roleId
       AND rg.btPlateforme = 1
       AND rg.btActif = 1
       AND rg.entrepriseId IS NULL

    /* Filtrage facultatif par statut */

    WHERE (
        @btActif IS NULL
        OR u.btActif = @btActif
    )

    ORDER BY
        estEditeur DESC,
        u.dtCreation DESC,
        u.utilisateurId DESC;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspListerUtilisateursDesactives] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspListerUtilisateursDesactives]
    @demandeurId INT,
    @entrepriseId INT = NULL,
    @boutiqueId INT = NULL
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @dtMaintenant DATETIME2(0) =
        SYSUTCDATETIME();

    DECLARE @btSuperAdmin BIT = 0;
    DECLARE @vcCodeRoleDemandeur VARCHAR(20);
    DECLARE @entrepriseDemandeurId INT;

    /* =====================================================
       1. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51120,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @entrepriseId IS NOT NULL AND @entrepriseId <= 0
        THROW 51121,
            N'L''identifiant de l''entreprise est invalide.',
            1;

    IF @boutiqueId IS NOT NULL AND @boutiqueId <= 0
        THROW 51122,
            N'L''identifiant de la boutique est invalide.',
            1;

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51123,
            N'Le demandeur est introuvable ou désactivé.',
            1;

    /* =====================================================
       2. VERIFICATION DU ROLE SUPER_ADMIN
       ===================================================== */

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

    /* =====================================================
       3. VERIFICATION DES ROLES ADMIN ET MANAGER
       ===================================================== */

    IF @btSuperAdmin = 0
    BEGIN

        /* Protection contre les affectations multiples */

        IF (
            SELECT COUNT(*)
            FROM dbo.tblUtilisateurEntreprise
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        ) > 1
            THROW 51124,
                N'Le demandeur possède plusieurs affectations actives.',
                1;

        SELECT
            @entrepriseDemandeurId = ue.entrepriseId,
            @vcCodeRoleDemandeur = r.vcCode

        FROM dbo.tblUtilisateurEntreprise AS ue

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = ue.roleId

        INNER JOIN dbo.tblEntreprise AS e
            ON e.entrepriseId = ue.entrepriseId

        WHERE ue.utilisateurId = @demandeurId
          AND ue.btActif = 1
          AND ue.dtFin IS NULL
          AND ue.dtAttribution <= @dtMaintenant

          AND r.btActif = 1
          AND r.btPlateforme = 0

          AND (
                r.entrepriseId IS NULL
                OR r.entrepriseId = ue.entrepriseId
          )

          AND e.btActif = 1;

        IF @vcCodeRoleDemandeur IS NULL
           OR @vcCodeRoleDemandeur NOT IN (
                'ADMIN',
                'MANAGER'
           )
            THROW 51125,
                N'Vous ne disposez pas des droits nécessaires.',
                1;

        /* Interdiction d'accéder à une autre entreprise */

        IF @entrepriseId IS NOT NULL
           AND @entrepriseId <> @entrepriseDemandeurId
            THROW 51126,
                N'Accès interdit aux utilisateurs de cette entreprise.',
                1;

        SET @entrepriseId = @entrepriseDemandeurId;

    END;

    /* =====================================================
       4. VERIFICATION DU FILTRE BOUTIQUE
       ===================================================== */

    IF @boutiqueId IS NOT NULL
    BEGIN

        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblBoutique AS b
            WHERE b.boutiqueId = @boutiqueId
              AND (
                    @entrepriseId IS NULL
                    OR b.entrepriseId = @entrepriseId
              )
        )
            THROW 51127,
                N'La boutique est introuvable ou non autorisée.',
                1;

        IF @btSuperAdmin = 0
           AND @vcCodeRoleDemandeur = 'MANAGER'
           AND NOT EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurBoutique AS ub

                INNER JOIN dbo.tblBoutique AS b
                    ON b.boutiqueId = ub.boutiqueId

                WHERE ub.utilisateurId = @demandeurId
                  AND ub.boutiqueId = @boutiqueId
                  AND ub.btActif = 1
                  AND ub.dtFin IS NULL
                  AND ub.dtDebut <= @dtMaintenant
                  AND b.btActif = 1
                  AND b.entrepriseId = @entrepriseId
           )
            THROW 51128,
                N'Vous ne gérez pas cette boutique.',
                1;

    END;

    /* =====================================================
       5. RECUPERATION DES UTILISATEURS DESACTIVES
       ===================================================== */

    SELECT
        u.utilisateurId,
        u.vcNom,
        u.vcPrenom,
        u.vcEmail,
        u.vcTelephone,
        u.vcAdresse,
        u.btActif,
        u.dtDerniereConnexion,
        u.dtCreation,
        u.dtLastUpdate,

        ue.utilisateurEntrepriseId,
        ue.entrepriseId,

        e.vcNomEntreprise,
        e.btActif AS btEntrepriseActive,

        COALESCE(rg.roleId, r.roleId) AS roleId,
        COALESCE(rg.vcCode, r.vcCode) AS vcCodeRole,
        COALESCE(rg.vcRole, r.vcRole) AS vcRole,

        CAST(
            CASE
                WHEN rg.vcCode = 'SUPER_ADMIN' THEN 1
                ELSE 0
            END AS BIT
        ) AS estEditeur

    FROM dbo.tblUtilisateur AS u

    LEFT JOIN dbo.tblUtilisateurEntreprise AS ue
        ON ue.utilisateurId = u.utilisateurId
       AND ue.btActif = 1
       AND ue.dtFin IS NULL
       AND ue.dtAttribution <= @dtMaintenant

    LEFT JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    LEFT JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId
       AND r.btPlateforme = 0
       AND (
            r.entrepriseId IS NULL
            OR r.entrepriseId = ue.entrepriseId
       )

    OUTER APPLY (
        SELECT TOP (1)
            rr.roleId,
            rr.vcCode,
            rr.vcRole

        FROM dbo.tblUtilisateurRoleGlobal AS urg

        INNER JOIN dbo.tblRefRole AS rr
            ON rr.roleId = urg.roleId

        WHERE urg.utilisateurId = u.utilisateurId
          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant
          AND rr.btPlateforme = 1
          AND rr.entrepriseId IS NULL

        ORDER BY
            CASE
                WHEN rr.vcCode = 'SUPER_ADMIN' THEN 0
                ELSE 1
            END,
            rr.roleId
    ) AS rg

    WHERE u.btActif = 0

      /* Exclusion des comptes jamais habilités,
         notamment les inscriptions en attente ou rejetées */

      AND (
            ue.utilisateurEntrepriseId IS NOT NULL
            OR rg.roleId IS NOT NULL
      )

      /* Filtrage par entreprise */

      AND (
            @entrepriseId IS NULL
            OR ue.entrepriseId = @entrepriseId
      )

      /* Filtrage par boutique */

      AND (
            @boutiqueId IS NULL

            OR EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurBoutique AS ub

                INNER JOIN dbo.tblBoutique AS b
                    ON b.boutiqueId = ub.boutiqueId

                WHERE ub.utilisateurId = u.utilisateurId
                  AND ub.boutiqueId = @boutiqueId
                  AND ub.btActif = 1
                  AND ub.dtFin IS NULL
                  AND ub.dtDebut <= @dtMaintenant
                  AND b.entrepriseId = ue.entrepriseId
            )
      )

      /* ===================================================
         6. APPLICATION DES DROITS D'ACCES
         =================================================== */

      AND (

            /* SUPER_ADMIN : accès global */

            @btSuperAdmin = 1

            OR (

                /* ADMIN : gérants et caissiers
                   de sa propre entreprise */

                @vcCodeRoleDemandeur = 'ADMIN'

                AND ue.entrepriseId =
                    @entrepriseDemandeurId

                AND r.vcCode IN (
                    'MANAGER',
                    'CAISSIER'
                )

                AND rg.roleId IS NULL

            )

            OR (

                /* MANAGER : caissiers de ses boutiques */

                @vcCodeRoleDemandeur = 'MANAGER'

                AND ue.entrepriseId =
                    @entrepriseDemandeurId

                AND r.vcCode = 'CAISSIER'

                AND rg.roleId IS NULL

                /* Au moins une boutique commune */

                AND EXISTS (
                    SELECT 1

                    FROM dbo.tblUtilisateurBoutique AS uc

                    INNER JOIN dbo.tblUtilisateurBoutique AS ug
                        ON ug.boutiqueId = uc.boutiqueId

                    INNER JOIN dbo.tblBoutique AS b
                        ON b.boutiqueId = uc.boutiqueId

                    WHERE uc.utilisateurId =
                        u.utilisateurId

                      AND ug.utilisateurId =
                        @demandeurId

                      AND uc.btActif = 1
                      AND uc.dtFin IS NULL
                      AND uc.dtDebut <= @dtMaintenant

                      AND ug.btActif = 1
                      AND ug.dtFin IS NULL
                      AND ug.dtDebut <= @dtMaintenant

                      AND b.btActif = 1
                      AND b.entrepriseId = @entrepriseId
                )

                /* Toutes les boutiques actives du caissier
                   doivent être couvertes par le gérant */

                AND NOT EXISTS (
                    SELECT 1

                    FROM dbo.tblUtilisateurBoutique AS uc

                    WHERE uc.utilisateurId =
                        u.utilisateurId

                      AND uc.btActif = 1
                      AND uc.dtFin IS NULL
                      AND uc.dtDebut <= @dtMaintenant

                      AND NOT EXISTS (
                          SELECT 1

                          FROM dbo.tblUtilisateurBoutique AS ug

                          INNER JOIN dbo.tblBoutique AS b
                              ON b.boutiqueId = ug.boutiqueId

                          WHERE ug.utilisateurId =
                              @demandeurId

                            AND ug.boutiqueId =
                              uc.boutiqueId

                            AND ug.btActif = 1
                            AND ug.dtFin IS NULL
                            AND ug.dtDebut <= @dtMaintenant

                            AND b.btActif = 1
                            AND b.entrepriseId = @entrepriseId
                      )
                )

            )

      )

      /* Protection contre les affectations
         multiples pour les utilisateurs ordinaires */

      AND (
            @btSuperAdmin = 1

            OR NOT EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateurEntreprise AS ua
                WHERE ua.utilisateurId = u.utilisateurId
                  AND ua.btActif = 1
                  AND ua.entrepriseId <> @entrepriseId
            )
      )

    ORDER BY
        u.dtLastUpdate DESC,
        u.utilisateurId DESC;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspListerUtilisateursParEntreprise] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspListerUtilisateursParEntreprise]
    @demandeurId INT,
    @entrepriseId INT,
    @btActif BIT = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0) =
        SYSUTCDATETIME();

    DECLARE @estEditeur BIT = 0;
    DECLARE @estAdministrateur BIT = 0;

    /* =====================================================
       1. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51030,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @entrepriseId IS NULL OR @entrepriseId <= 0
        THROW 51031,
            N'L''identifiant de l''entreprise est obligatoire.',
            1;

    /* =====================================================
       2. VERIFICATION DU DEMANDEUR
       ===================================================== */

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @demandeurId
          AND btActif = 1
    )
        THROW 51032,
            N'Le demandeur est inexistant ou désactivé.',
            1;

    /* =====================================================
       3. VERIFICATION DU ROLE GLOBAL SUPER_ADMIN
       ===================================================== */

    IF EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateurRoleGlobal AS urg

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = urg.roleId

        WHERE urg.utilisateurId = @demandeurId
          AND urg.btActif = 1
          AND urg.dtFin IS NULL
          AND urg.dtAttribution <= @dtMaintenant
          AND r.btActif = 1
          AND r.btPlateforme = 1
          AND r.entrepriseId IS NULL
          AND r.vcCode = 'SUPER_ADMIN'
    )
    BEGIN
        SET @estEditeur = 1;
    END;

    /* =====================================================
       4. VERIFICATION DU ROLE ADMIN DANS L'ENTREPRISE
       ===================================================== */

    IF EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateurEntreprise AS ue

        INNER JOIN dbo.tblRefRole AS r
            ON r.roleId = ue.roleId

        INNER JOIN dbo.tblEntreprise AS e
            ON e.entrepriseId = ue.entrepriseId

        WHERE ue.utilisateurId = @demandeurId
          AND ue.entrepriseId = @entrepriseId
          AND ue.btActif = 1
          AND ue.dtFin IS NULL
          AND ue.dtAttribution <= @dtMaintenant
          AND e.btActif = 1
          AND r.btActif = 1
          AND r.btPlateforme = 0
          AND r.vcCode = 'ADMIN'
          AND (
              r.entrepriseId IS NULL
              OR r.entrepriseId = ue.entrepriseId
          )
    )
    BEGIN
        SET @estAdministrateur = 1;
    END;

    /* =====================================================
       5. CONTROLE DES AUTORISATIONS
       ===================================================== */

    IF @estEditeur = 0 AND @estAdministrateur = 0
        THROW 51033,
            N'Accès refusé aux utilisateurs de cette entreprise.',
            1;

    /* =====================================================
       6. VERIFICATION DE L'ENTREPRISE
       ===================================================== */

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblEntreprise
        WHERE entrepriseId = @entrepriseId
    )
        THROW 51034,
            N'Cette entreprise est introuvable.',
            1;

    /* =====================================================
       7. LISTE DES UTILISATEURS DE L'ENTREPRISE

       Les comptes désactivés restent consultables.
       Les anciennes affectations terminées sont exclues.
       ===================================================== */

    SELECT
        u.utilisateurId,
        u.vcNom,
        u.vcPrenom,
        u.vcEmail,
        u.vcTelephone,
        u.vcAdresse,
        u.btActif,
        u.dtDerniereConnexion,
        u.dtCreation,
        u.dtLastUpdate,

        ue.utilisateurEntrepriseId,
        ue.entrepriseId,
        ue.dtAttribution,

        e.vcNomEntreprise,
        e.btActif AS btEntrepriseActive,

        r.roleId,
        r.vcCode AS vcCodeRole,
        r.vcRole,

        r.btActif AS btRoleActif

    FROM dbo.tblUtilisateurEntreprise AS ue

    INNER JOIN dbo.tblUtilisateur AS u
        ON u.utilisateurId = ue.utilisateurId

    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId
       AND r.btPlateforme = 0
       AND (
           r.entrepriseId IS NULL
           OR r.entrepriseId = ue.entrepriseId
       )

    WHERE ue.entrepriseId = @entrepriseId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= @dtMaintenant

      AND (
          @btActif IS NULL
          OR u.btActif = @btActif
      )

    ORDER BY
        CASE r.vcCode
            WHEN 'ADMIN' THEN 1
            WHEN 'MANAGER' THEN 2
            WHEN 'CAISSIER' THEN 3
            ELSE 4
        END,
        u.vcNom,
        u.vcPrenom,
        u.utilisateurId;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspModifierMotDePasse] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspModifierMotDePasse]
    @utilisateurId INT,
    @vcAncienMotDePasseHash VARCHAR(255),
    @vcNouveauMotDePasseHash VARCHAR(255)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @vcMotDePasseActuelHash VARCHAR(255);
    DECLARE @btUtilisateurActif BIT;
    DECLARE @dtMaintenant DATETIME2(0);

    /* =====================================================
       1. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
        THROW 51180,
            N'L''identifiant de l''utilisateur est obligatoire.',
            1;

    IF @vcAncienMotDePasseHash IS NULL
       OR LEN(@vcAncienMotDePasseHash) = 0
        THROW 51181,
            N'L''empreinte actuelle du mot de passe est obligatoire.',
            1;

    IF @vcNouveauMotDePasseHash IS NULL
       OR LEN(@vcNouveauMotDePasseHash) <> 60
       OR LEFT(@vcNouveauMotDePasseHash, 4)
          NOT IN ('$2a$', '$2b$', '$2y$')
        THROW 51182,
            N'La nouvelle empreinte bcrypt est invalide.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* =================================================
           2. RECUPERATION ET VERROUILLAGE DU COMPTE
           ================================================= */

        SELECT
            @vcMotDePasseActuelHash = vcMotDePasseHash,
            @btUtilisateurActif = btActif

        FROM dbo.tblUtilisateur
            WITH (UPDLOCK, HOLDLOCK)

        WHERE utilisateurId = @utilisateurId;

        /* =================================================
           3. VERIFICATION DE L'EXISTENCE DU COMPTE
           ================================================= */

        IF @btUtilisateurActif IS NULL
            THROW 51183,
                N'Le compte utilisateur est introuvable.',
                1;

        /* =================================================
           4. VERIFICATION DU STATUT DU COMPTE
           ================================================= */

        IF @btUtilisateurActif = 0
            THROW 51184,
                N'Un compte désactivé ne peut pas modifier son mot de passe.',
                1;

        /* =================================================
           5. VERIFICATION DE L'EMPREINTE ACTUELLE

           Comparaison binaire pour respecter exactement
           les majuscules et minuscules du hash bcrypt.

           La vérification du mot de passe en clair
           est effectuée préalablement dans Node.js.
           ================================================= */

        IF CONVERT(
                VARBINARY(255),
                @vcMotDePasseActuelHash
           )
           <>
           CONVERT(
                VARBINARY(255),
                @vcAncienMotDePasseHash
           )
            THROW 51185,
                N'Le mot de passe a été modifié. Veuillez recommencer.',
                1;

        /* =================================================
           6. VERIFICATION DE LA NOUVELLE EMPREINTE
           ================================================= */

        IF CONVERT(
                VARBINARY(255),
                @vcMotDePasseActuelHash
           )
           =
           CONVERT(
                VARBINARY(255),
                @vcNouveauMotDePasseHash
           )
            THROW 51186,
                N'La nouvelle empreinte doit être différente de l''ancienne.',
                1;

        /* =================================================
           7. MODIFICATION DU MOT DE PASSE
           ================================================= */

        UPDATE dbo.tblUtilisateur
        SET
            vcMotDePasseHash = @vcNouveauMotDePasseHash,
            dtLastUpdate = @dtMaintenant

        WHERE utilisateurId = @utilisateurId;

        /* =================================================
           8. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           9. RETOUR DU RESULTAT

           Aucune empreinte de mot de passe retournée.
           ================================================= */

        SELECT
            @utilisateurId AS utilisateurId,
            CAST(1 AS BIT) AS btMotDePasseModifie,
            @dtMaintenant AS dtModification,
            N'Mot de passe modifié avec succès.' AS vcMessage;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspModifierStatutUtilisateur] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspModifierStatutUtilisateur]
    @demandeurId INT,
    @utilisateurId INT,
    @btActif BIT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0);

    DECLARE @estEditeur BIT = 0;
    DECLARE @estCibleEditeur BIT = 0;
    DECLARE @estAutorise BIT = 0;

    DECLARE @btStatutActuel BIT;
    DECLARE @iSuperAdminsActifs INT;
    DECLARE @iResultatVerrou INT;

    /* =====================================================
       1. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51050,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
        THROW 51051,
            N'L''identifiant de l''utilisateur est obligatoire.',
            1;

    IF @btActif IS NULL
        THROW 51052,
            N'Le nouveau statut est obligatoire.',
            1;

    /* Interdiction de désactiver son propre compte */

    IF @demandeurId = @utilisateurId AND @btActif = 0
        THROW 51053,
            N'Vous ne pouvez pas désactiver votre propre compte.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        /* =================================================
           2. PROTECTION CONTRE LES OPERATIONS SIMULTANEES
           ================================================= */

        EXEC @iResultatVerrou = sys.sp_getapplock
            @Resource = N'GestionStatutUtilisateurV3',
            @LockMode = 'Exclusive',
            @LockOwner = 'Transaction',
            @LockTimeout = 10000;

        IF @iResultatVerrou < 0
            THROW 51054,
                N'Une autre modification est en cours. Veuillez réessayer.',
                1;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* =================================================
           3. VERIFICATION DU DEMANDEUR
           ================================================= */

        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (UPDLOCK, HOLDLOCK)
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51055,
                N'Le demandeur est inexistant ou désactivé.',
                1;

        /* =================================================
           4. VERIFICATION DU ROLE GLOBAL SUPER_ADMIN
           ================================================= */

        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS urg

            INNER JOIN dbo.tblRefRole AS r
                ON r.roleId = urg.roleId

            WHERE urg.utilisateurId = @demandeurId
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND urg.dtAttribution <= @dtMaintenant
              AND r.btActif = 1
              AND r.btPlateforme = 1
              AND r.entrepriseId IS NULL
              AND r.vcCode = 'SUPER_ADMIN'
        )
        BEGIN
            SET @estEditeur = 1;
        END;

        /* =================================================
           5. PROTECTION DES COMPTES DE PLATEFORME
           ================================================= */

        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS urg

            INNER JOIN dbo.tblRefRole AS r
                ON r.roleId = urg.roleId

            WHERE urg.utilisateurId = @utilisateurId
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND r.btPlateforme = 1
        )
        BEGIN
            SET @estCibleEditeur = 1;
        END;

        /* =================================================
           6. VERIFICATION DES AUTORISATIONS
           ================================================= */

        /* -------------------------------------------------
           6.1. SUPER_ADMIN

           Peut administrer les utilisateurs de la plateforme.
           ------------------------------------------------- */

        IF @estEditeur = 1
        BEGIN
            SET @estAutorise = 1;
        END;

        /* -------------------------------------------------
           6.2. ADMIN

           Peut activer et désactiver les gérants et
           les caissiers de sa propre entreprise.
           ------------------------------------------------- */

        IF @estAutorise = 0
           AND @estCibleEditeur = 0
           AND EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurEntreprise AS ud

                INNER JOIN dbo.tblRefRole AS rd
                    ON rd.roleId = ud.roleId

                INNER JOIN dbo.tblUtilisateurEntreprise AS uc
                    ON uc.entrepriseId = ud.entrepriseId

                INNER JOIN dbo.tblRefRole AS rc
                    ON rc.roleId = uc.roleId

                INNER JOIN dbo.tblEntreprise AS e
                    ON e.entrepriseId = ud.entrepriseId

                WHERE ud.utilisateurId = @demandeurId
                  AND uc.utilisateurId = @utilisateurId

                  AND ud.btActif = 1
                  AND ud.dtFin IS NULL
                  AND ud.dtAttribution <= @dtMaintenant

                  AND uc.btActif = 1
                  AND uc.dtFin IS NULL
                  AND uc.dtAttribution <= @dtMaintenant

                  AND e.btActif = 1

                  AND rd.btActif = 1
                  AND rd.btPlateforme = 0
                  AND rd.vcCode = 'ADMIN'

                  AND rc.btActif = 1
                  AND rc.btPlateforme = 0
                  AND rc.vcCode IN ('MANAGER', 'CAISSIER')

                  AND (
                      rd.entrepriseId IS NULL
                      OR rd.entrepriseId = ud.entrepriseId
                  )

                  AND (
                      rc.entrepriseId IS NULL
                      OR rc.entrepriseId = uc.entrepriseId
                  )

                  /* Protection contre les affectations
                     simultanées à plusieurs entreprises */

                  AND NOT EXISTS (
                      SELECT 1
                      FROM dbo.tblUtilisateurEntreprise AS ua
                      WHERE ua.utilisateurId = @utilisateurId
                        AND ua.btActif = 1
                        AND ua.entrepriseId <> uc.entrepriseId
                  )
           )
        BEGIN
            SET @estAutorise = 1;
        END;

        /* -------------------------------------------------
           6.3. MANAGER

           Peut activer et désactiver uniquement les
           caissiers affectés à ses propres boutiques.
           ------------------------------------------------- */

        IF @estAutorise = 0
           AND @estCibleEditeur = 0
           AND EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurEntreprise AS ud

                INNER JOIN dbo.tblRefRole AS rd
                    ON rd.roleId = ud.roleId

                INNER JOIN dbo.tblUtilisateurEntreprise AS uc
                    ON uc.entrepriseId = ud.entrepriseId

                INNER JOIN dbo.tblRefRole AS rc
                    ON rc.roleId = uc.roleId

                INNER JOIN dbo.tblEntreprise AS e
                    ON e.entrepriseId = ud.entrepriseId

                INNER JOIN dbo.tblUtilisateurBoutique AS bd
                    ON bd.utilisateurId = ud.utilisateurId

                INNER JOIN dbo.tblUtilisateurBoutique AS bc
                    ON bc.utilisateurId = uc.utilisateurId
                   AND bc.boutiqueId = bd.boutiqueId

                INNER JOIN dbo.tblBoutique AS b
                    ON b.boutiqueId = bd.boutiqueId
                   AND b.entrepriseId = ud.entrepriseId

                WHERE ud.utilisateurId = @demandeurId
                  AND uc.utilisateurId = @utilisateurId

                  /* Affectations à l'entreprise */

                  AND ud.btActif = 1
                  AND ud.dtFin IS NULL
                  AND ud.dtAttribution <= @dtMaintenant

                  AND uc.btActif = 1
                  AND uc.dtFin IS NULL
                  AND uc.dtAttribution <= @dtMaintenant

                  /* Entreprise et boutique actives */

                  AND e.btActif = 1
                  AND b.btActif = 1

                  /* Le demandeur doit être un MANAGER */

                  AND rd.btActif = 1
                  AND rd.btPlateforme = 0
                  AND rd.vcCode = 'MANAGER'

                  /* La cible doit être un CAISSIER */

                  AND rc.btActif = 1
                  AND rc.btPlateforme = 0
                  AND rc.vcCode = 'CAISSIER'

                  AND (
                      rd.entrepriseId IS NULL
                      OR rd.entrepriseId = ud.entrepriseId
                  )

                  AND (
                      rc.entrepriseId IS NULL
                      OR rc.entrepriseId = uc.entrepriseId
                  )

                  /* Affectation du gérant à la boutique */

                  AND bd.btActif = 1
                  AND bd.dtFin IS NULL
                  AND bd.dtDebut <= @dtMaintenant

                  /* Affectation du caissier à la boutique */

                  AND bc.btActif = 1
                  AND bc.dtFin IS NULL
                  AND bc.dtDebut <= @dtMaintenant

                  /* Protection contre les affectations
                     simultanées à plusieurs entreprises */

                  AND NOT EXISTS (
                      SELECT 1
                      FROM dbo.tblUtilisateurEntreprise AS ua
                      WHERE ua.utilisateurId = @utilisateurId
                        AND ua.btActif = 1
                        AND ua.entrepriseId <> uc.entrepriseId
                  )

                  /* Vérifier que toutes les affectations
                     actives du caissier sont couvertes
                     par les boutiques du gérant.

                     Le statut du compte étant global,
                     un gérant ne doit pas désactiver
                     un caissier d'une autre boutique. */

                  AND NOT EXISTS (
                      SELECT 1

                      FROM dbo.tblUtilisateurBoutique AS ba

                      WHERE ba.utilisateurId = @utilisateurId
                        AND ba.btActif = 1
                        AND ba.dtFin IS NULL

                        AND NOT EXISTS (
                            SELECT 1

                            FROM dbo.tblUtilisateurBoutique AS bg

                            INNER JOIN dbo.tblBoutique AS bgInfo
                                ON bgInfo.boutiqueId = bg.boutiqueId

                            WHERE bg.utilisateurId = @demandeurId
                              AND bg.boutiqueId = ba.boutiqueId
                              AND bg.btActif = 1
                              AND bg.dtFin IS NULL
                              AND bg.dtDebut <= @dtMaintenant
                              AND bgInfo.entrepriseId = ud.entrepriseId
                              AND bgInfo.btActif = 1
                        )
                  )
           )
        BEGIN
            SET @estAutorise = 1;
        END;

        /* -------------------------------------------------
           6.4. REFUS DES ACCES NON AUTORISES
           ------------------------------------------------- */

        IF @estAutorise = 0
            THROW 51056,
                N'Vous ne pouvez pas modifier le statut de cet utilisateur.',
                1;

        /* =================================================
           7. RECUPERATION DU STATUT ACTUEL
           ================================================= */

        SELECT
            @btStatutActuel = btActif

        FROM dbo.tblUtilisateur WITH (UPDLOCK, HOLDLOCK)

        WHERE utilisateurId = @utilisateurId;

        IF @btStatutActuel IS NULL
            THROW 51057,
                N'Utilisateur introuvable.',
                1;

        /* =================================================
           8. PROTECTION DU DERNIER SUPER_ADMIN ACTIF
           ================================================= */

        IF @btActif = 0
           AND @btStatutActuel = 1
           AND EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurRoleGlobal AS urg

                INNER JOIN dbo.tblRefRole AS r
                    ON r.roleId = urg.roleId

                WHERE urg.utilisateurId = @utilisateurId
                  AND urg.btActif = 1
                  AND urg.dtFin IS NULL
                  AND urg.dtAttribution <= @dtMaintenant
                  AND r.btActif = 1
                  AND r.btPlateforme = 1
                  AND r.entrepriseId IS NULL
                  AND r.vcCode = 'SUPER_ADMIN'
           )
        BEGIN

            SELECT
                @iSuperAdminsActifs =
                    COUNT(DISTINCT u.utilisateurId)

            FROM dbo.tblUtilisateur AS u

            INNER JOIN dbo.tblUtilisateurRoleGlobal AS urg
                ON urg.utilisateurId = u.utilisateurId

            INNER JOIN dbo.tblRefRole AS r
                ON r.roleId = urg.roleId

            WHERE u.btActif = 1
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND urg.dtAttribution <= @dtMaintenant
              AND r.btActif = 1
              AND r.btPlateforme = 1
              AND r.entrepriseId IS NULL
              AND r.vcCode = 'SUPER_ADMIN';

            IF @iSuperAdminsActifs <= 1
                THROW 51058,
                    N'Impossible de désactiver le dernier SUPER_ADMIN actif.',
                    1;

        END;

        /* =================================================
           9. MODIFICATION DU STATUT

           Aucune suppression physique.
           Aucune suppression des affectations.
           Aucune suppression de l'historique.
           ================================================= */

        IF @btStatutActuel <> @btActif
        BEGIN

            UPDATE dbo.tblUtilisateur
            SET
                btActif = @btActif,
                dtLastUpdate = @dtMaintenant

            WHERE utilisateurId = @utilisateurId;

        END;

        /* =================================================
           10. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           11. RETOUR DU PROFIL UTILISATEUR
           ================================================= */

        SELECT
            utilisateurId,
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcAdresse,
            btActif,
            dtDerniereConnexion,
            dtCreation,
            dtLastUpdate

        FROM dbo.tblUtilisateur

        WHERE utilisateurId = @utilisateurId;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspModifierUtilisateur] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspModifierUtilisateur]
    @demandeurId INT,
    @utilisateurId INT,
    @vcNom VARCHAR(50) = NULL,
    @vcPrenom VARCHAR(50) = NULL,
    @vcEmail VARCHAR(100) = NULL,
    @vcTelephone VARCHAR(20) = NULL,
    @vcAdresse VARCHAR(150) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0) =
        SYSUTCDATETIME();

    DECLARE @estEditeur BIT = 0;
    DECLARE @estCibleEditeur BIT = 0;
    DECLARE @estAutorise BIT = 0;

    /* =====================================================
       1. VALIDATION DES IDENTIFIANTS
       ===================================================== */

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51040,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
        THROW 51041,
            N'L''identifiant de l''utilisateur est obligatoire.',
            1;

    /* =====================================================
       2. NETTOYAGE DES PARAMETRES
       ===================================================== */

    SET @vcNom =
        NULLIF(LTRIM(RTRIM(@vcNom)), '');

    SET @vcPrenom =
        NULLIF(LTRIM(RTRIM(@vcPrenom)), '');

    SET @vcEmail =
        NULLIF(LOWER(LTRIM(RTRIM(@vcEmail))), '');

    SET @vcTelephone =
        NULLIF(LTRIM(RTRIM(@vcTelephone)), '');

    SET @vcAdresse =
        NULLIF(LTRIM(RTRIM(@vcAdresse)), '');

    BEGIN TRY

        BEGIN TRANSACTION;

        /* =================================================
           3. VERIFICATION DU DEMANDEUR
           ================================================= */

        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateur
            WHERE utilisateurId = @demandeurId
              AND btActif = 1
        )
            THROW 51042,
                N'Le demandeur est inexistant ou désactivé.',
                1;

        /* =================================================
           4. VERIFICATION DU ROLE GLOBAL DU DEMANDEUR
           ================================================= */

        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS urg

            INNER JOIN dbo.tblRefRole AS r
                ON r.roleId = urg.roleId

            WHERE urg.utilisateurId = @demandeurId
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND urg.dtAttribution <= @dtMaintenant
              AND r.btActif = 1
              AND r.btPlateforme = 1
              AND r.entrepriseId IS NULL
              AND r.vcCode = 'SUPER_ADMIN'
        )
        BEGIN
            SET @estEditeur = 1;
        END;

        /* =================================================
           5. PROTECTION DES UTILISATEURS DE PLATEFORME
           ================================================= */

        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal AS urg

            INNER JOIN dbo.tblRefRole AS r
                ON r.roleId = urg.roleId

            WHERE urg.utilisateurId = @utilisateurId
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND r.btPlateforme = 1
        )
        BEGIN
            SET @estCibleEditeur = 1;
        END;

        /* =================================================
           6. VERIFICATION DES AUTORISATIONS
           ================================================= */

        /* Modification de son propre profil */

        IF @demandeurId = @utilisateurId
        BEGIN
            SET @estAutorise = 1;
        END;

        /* Administration globale */

        IF @estEditeur = 1
        BEGIN
            SET @estAutorise = 1;
        END;

        /* ADMIN : modification des gérants et caissiers
           appartenant à sa propre entreprise */

        IF @estAutorise = 0
           AND @estCibleEditeur = 0
           AND EXISTS (
                SELECT 1

                FROM dbo.tblUtilisateurEntreprise AS ud

                INNER JOIN dbo.tblRefRole AS rd
                    ON rd.roleId = ud.roleId

                INNER JOIN dbo.tblUtilisateurEntreprise AS uc
                    ON uc.entrepriseId = ud.entrepriseId

                INNER JOIN dbo.tblRefRole AS rc
                    ON rc.roleId = uc.roleId

                INNER JOIN dbo.tblEntreprise AS e
                    ON e.entrepriseId = ud.entrepriseId

                WHERE ud.utilisateurId = @demandeurId
                  AND uc.utilisateurId = @utilisateurId

                  AND ud.btActif = 1
                  AND ud.dtFin IS NULL
                  AND ud.dtAttribution <= @dtMaintenant

                  AND uc.btActif = 1
                  AND uc.dtFin IS NULL
                  AND uc.dtAttribution <= @dtMaintenant

                  AND e.btActif = 1

                  AND rd.btActif = 1
                  AND rd.btPlateforme = 0
                  AND rd.vcCode = 'ADMIN'

                  AND rc.btActif = 1
                  AND rc.btPlateforme = 0
                  AND rc.vcCode IN ('MANAGER', 'CAISSIER')

                  AND (
                      rd.entrepriseId IS NULL
                      OR rd.entrepriseId = ud.entrepriseId
                  )

                  AND (
                      rc.entrepriseId IS NULL
                      OR rc.entrepriseId = uc.entrepriseId
                  )
           )
        BEGIN
            SET @estAutorise = 1;
        END;

        IF @estAutorise = 0
            THROW 51043,
                N'Vous ne pouvez pas modifier cet utilisateur.',
                1;

        /* =================================================
           7. VERIFICATION DE L'UTILISATEUR CIBLE
           ================================================= */

        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateur WITH (UPDLOCK, HOLDLOCK)
            WHERE utilisateurId = @utilisateurId
        )
            THROW 51044,
                N'Utilisateur introuvable.',
                1;

        /* =================================================
           8. VERIFICATION DES DOUBLONS
           ================================================= */

        IF @vcEmail IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcEmail = @vcEmail
                  AND utilisateurId <> @utilisateurId
           )
            THROW 51045,
                N'Cette adresse email est déjà utilisée.',
                1;

        IF @vcTelephone IS NOT NULL
           AND EXISTS (
                SELECT 1
                FROM dbo.tblUtilisateur
                WHERE vcTelephone = @vcTelephone
                  AND utilisateurId <> @utilisateurId
           )
            THROW 51046,
                N'Ce numéro de téléphone est déjà utilisé.',
                1;

        /* =================================================
           9. MODIFICATION DU PROFIL

           NULL signifie : conserver la valeur actuelle.
           ================================================= */

        UPDATE dbo.tblUtilisateur
        SET
            vcNom = COALESCE(@vcNom, vcNom),

            vcPrenom = COALESCE(@vcPrenom, vcPrenom),

            vcEmail = COALESCE(@vcEmail, vcEmail),

            vcTelephone = COALESCE(
                @vcTelephone, vcTelephone
            ),

            vcAdresse = COALESCE(
                @vcAdresse, vcAdresse
            ),

            dtLastUpdate = @dtMaintenant

        WHERE utilisateurId = @utilisateurId;

        /* =================================================
           10. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           11. RETOUR DU PROFIL MODIFIE
           ================================================= */

        SELECT
            utilisateurId,
            vcNom,
            vcPrenom,
            vcEmail,
            vcTelephone,
            vcAdresse,
            btActif,
            dtDerniereConnexion,
            dtCreation,
            dtLastUpdate

        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @utilisateurId;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 51047,
                N'Cet email ou ce téléphone est déjà utilisé.',
                1;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspMouvementStock] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

/* --- 4. La procedure, branche d'entree corrigee ------------------------- */
-- CREATE OR ALTER : pas de garde, toujours rejouee. Texte identique a celui du
-- schema complet (section 19), extrait de ce fichier pour eviter toute
-- divergence entre les deux livrables.

CREATE   PROCEDURE [dbo].[uspMouvementStock]
    @boutiqueId           INT,
    @produitId            BIGINT,
    @typeMouvementStockId INT,
    @dcQuantite           DECIMAL(18,3),           -- signée : > 0 entrée, < 0 sortie
    @userId       INT,
    @lotProduitId           INT           = NULL,    -- lot imposé, en entrée comme en sortie ; NULL en sortie = FEFO
    @dtPeremption       DATE          = NULL,
    @dcPrixAchatUnitaire  DECIMAL(18,2) = NULL,
    @approvisionnementDetailId        INT           = NULL,
    @vcTypeReference      VARCHAR(30)   = NULL,
    @referenceId          BIGINT        = NULL,
    @vcCommentaire        VARCHAR(150)  = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @iDirection     INT,
            @dcStock        DECIMAL(18,3),
            @dcReste        DECIMAL(18,3),
            @dcPrise        DECIMAL(18,3),
            @lotCourant     INT,
            @dcDispoLot     DECIMAL(18,3),
            @dcTotalLots    DECIMAL(18,3),
            @dcCoutLot      DECIMAL(18,2),
            @dcCoutMoyen    DECIMAL(18,2),
            @dtPeremptionLot DATE,
            @vcMsg          NVARCHAR(400);

    /* ----- Validations, avant toute écriture ----- */
    IF @dcQuantite = 0
    BEGIN
        RAISERROR(N'uspMouvementStock : la quantité ne peut pas être nulle.', 16, 1);
        RETURN;
    END;

    IF NOT EXISTS (SELECT 1 FROM dbo.tblProduit
                   WHERE boutiqueId = @boutiqueId AND produitId = @produitId)
    BEGIN
        RAISERROR(N'uspMouvementStock : le produit %I64d n''appartient pas à la boutique %d.', 16, 1, @produitId, @boutiqueId);
        RETURN;
    END;

    SELECT @iDirection = iDirection
    FROM dbo.tblRefTypeMouvementStock
    WHERE typeMouvementStockId = @typeMouvementStockId;

    IF @iDirection IS NULL
    BEGIN
        RAISERROR(N'uspMouvementStock : type de mouvement %d inconnu.', 16, 1, @typeMouvementStockId);
        RETURN;
    END;

    -- Le signe de la quantité doit correspondre au sens déclaré du type.
    IF @iDirection <> 0 AND SIGN(@dcQuantite) <> @iDirection
    BEGIN
        RAISERROR(N'uspMouvementStock : le signe de la quantité contredit le sens du type de mouvement (iDirection = %d).', 16, 1, @iDirection);
        RETURN;
    END;

    IF @vcTypeReference IS NOT NULL
       AND @vcTypeReference NOT IN ('VENTE','APPROVISIONNEMENT','TRANSFERT','AJUSTEMENT','INVENTAIRE','REMBOURSEMENT')
    BEGIN
        RAISERROR(N'uspMouvementStock : vcTypeReference « %s » hors des valeurs admises.', 16, 1, @vcTypeReference);
        RETURN;
    END;

    /* ----- Lot désigné par l'appelant : validation et reprise de la date -----
       Un lot et une date de péremption sont deux noms de la même chose :
       UQ_tblLotProduit (boutiqueId, produitId, dtPeremption) fait correspondre
       exactement un lot à une date, et réciproquement.

       Déduire la date ici rend @lotProduitId opérant EN ENTRÉE. Sans cette
       reprise, la branche d'entrée l'ignorait : le stock était crédité, aucun
       lot ne l'était, et le journal mentionnait quand même le lot. Résultat,
       tblStockBoutique et la somme des lots se désaccordaient en silence —
       l'anomalie que vwStockProduit.dcEcartLots signale après coup. */
    IF @lotProduitId IS NOT NULL
    BEGIN
        SELECT @dtPeremptionLot = dtPeremption
        FROM dbo.tblLotProduit
        WHERE lotProduitId = @lotProduitId
          AND boutiqueId   = @boutiqueId
          AND produitId    = @produitId;

        IF @dtPeremptionLot IS NULL
        BEGIN
            RAISERROR(N'uspMouvementStock : lot %d inconnu pour ce produit et cette boutique.', 16, 1, @lotProduitId);
            RETURN;
        END;

        -- Les deux paramètres désignent alors DEUX lots différents. Arbitrer à
        -- la place de l'appelant créditerait le mauvais lot sans rien signaler :
        -- le stock total resterait juste, seuls les lots seraient faux, et la
        -- faute n'apparaîtrait que des semaines plus tard sur un état de
        -- péremption. Passer les deux de façon COHÉRENTE reste accepté.
        IF @dtPeremption IS NOT NULL AND @dtPeremption <> @dtPeremptionLot
        BEGIN
            SET @vcMsg = N'uspMouvementStock : le lot ' + CONVERT(NVARCHAR(12), @lotProduitId)
                       + N' périme le ' + CONVERT(NVARCHAR(10), @dtPeremptionLot, 23)
                       + N', mais @dtPeremption vaut ' + CONVERT(NVARCHAR(10), @dtPeremption, 23)
                       + N'. Ces deux paramètres désignent des lots différents : ne passez que l''un des deux.';
            RAISERROR(@vcMsg, 16, 1);
            RETURN;
        END;

        -- À partir d'ici, un lot fourni implique toujours une date : il est donc
        -- impossible d'écrire une ligne de journal qui mentionne un lot que la
        -- procédure n'a pas touché.
        SET @dtPeremption = @dtPeremptionLot;
    END;

    BEGIN TRY
        BEGIN TRANSACTION;

        /* ----- 1. Ligne de stock garantie et verrouillée ----- */
        IF NOT EXISTS (SELECT 1 FROM dbo.tblStockBoutique WITH (UPDLOCK, HOLDLOCK)
                       WHERE boutiqueId = @boutiqueId AND produitId = @produitId)
            INSERT dbo.tblStockBoutique (boutiqueId, produitId) VALUES (@boutiqueId, @produitId);

        SELECT @dcStock = dcQuantiteDisponible
        FROM dbo.tblStockBoutique WITH (UPDLOCK, ROWLOCK)
        WHERE boutiqueId = @boutiqueId AND produitId = @produitId;

        /* ============================= ENTRÉE ============================= */
        IF @dcQuantite > 0
        BEGIN
            -- Date non fournie mais ligne d'approvisionnement désignée : on lit
            -- la péremption déclarée à la réception. La date cesse ainsi d'être
            -- un paramètre volatile — elle a un domicile en base.
            IF @dtPeremption IS NULL AND @approvisionnementDetailId IS NOT NULL
                SELECT @dtPeremption = dtPeremption
                FROM dbo.tblApprovisionnementDetail
                WHERE approvisionnementDetailId = @approvisionnementDetailId;

            -- @dtPeremption DÉCLENCHE le suivi par lot : fourni, on crée ou on
            -- abonde le lot de cette péremption ; absent, le produit n'est pas
            -- suivi par lot et seul tblStockBoutique est mis à jour.
            IF @dtPeremption IS NOT NULL
            BEGIN
                SELECT @lotCourant = lotProduitId
                FROM dbo.tblLotProduit WITH (UPDLOCK, ROWLOCK)
                WHERE boutiqueId = @boutiqueId AND produitId = @produitId AND dtPeremption = @dtPeremption;

                IF @lotCourant IS NULL
                BEGIN
                    INSERT dbo.tblLotProduit (boutiqueId, produitId, approvisionnementDetailId,
                                            dtPeremption, dcQuantiteInitiale, dcQuantiteRestante,
                                            dcPrixAchatUnitaire)
                    VALUES (@boutiqueId, @produitId, @approvisionnementDetailId,
                            @dtPeremption, @dcQuantite, @dcQuantite,
                            ISNULL(@dcPrixAchatUnitaire, 0));
                    SET @lotCourant = SCOPE_IDENTITY();
                END
                ELSE
                    UPDATE dbo.tblLotProduit
                    SET dcQuantiteInitiale  = dcQuantiteInitiale + @dcQuantite,
                        dcQuantiteRestante  = dcQuantiteRestante + @dcQuantite,
                        dcPrixAchatUnitaire = ISNULL(@dcPrixAchatUnitaire, dcPrixAchatUnitaire)
                    WHERE lotProduitId = @lotCourant;

                SET @lotProduitId = @lotCourant;
            END;

            INSERT dbo.tblMouvementStock (boutiqueId, produitId, lotProduitId, typeMouvementStockId,
                                          dcQuantite, dcStockAvant, dcStockApres, dcPrixUnitaire,
                                          vcTypeReference, referenceId, userId, vcCommentaire)
            VALUES (@boutiqueId, @produitId, @lotProduitId, @typeMouvementStockId,
                    @dcQuantite, @dcStock, @dcStock + @dcQuantite, @dcPrixAchatUnitaire,
                    @vcTypeReference, @referenceId, @userId, @vcCommentaire);

            -- Coût Unitaire Moyen Pondéré : (stock avant x coût actuel
            -- + quantité entrée x prix d'entrée) / stock après.
            -- @dcStock vaut encore le stock AVANT l'entrée à ce point.
            IF @dcPrixAchatUnitaire IS NOT NULL
                UPDATE dbo.tblProduit
                SET dcPrixAchatMoyen = CAST(
                        ((@dcStock * dcPrixAchatMoyen) + (@dcQuantite * @dcPrixAchatUnitaire))
                        / (@dcStock + @dcQuantite) AS DECIMAL(18,2))
                WHERE boutiqueId = @boutiqueId AND produitId = @produitId;

            SET @dcStock = @dcStock + @dcQuantite;
        END
        /* ============================= SORTIE ============================= */
        ELSE
        BEGIN
            SET @dcReste = -@dcQuantite;

            IF @dcReste > @dcStock
            BEGIN
                -- RAISERROR n'accepte pas de substitution de type decimal :
                -- le message est composé avant d'être levé.
                SET @vcMsg = N'uspMouvementStock : stock insuffisant (disponible '
                           + CONVERT(NVARCHAR(30), @dcStock) + N', demandé '
                           + CONVERT(NVARCHAR(30), @dcReste) + N').';
                ROLLBACK TRANSACTION;
                RAISERROR(@vcMsg, 16, 1);
                RETURN;
            END;

            -- Lot imposé par l'appelant
            IF @lotProduitId IS NOT NULL
            BEGIN
                SELECT @dcDispoLot = dcQuantiteRestante, @dcCoutLot = dcPrixAchatUnitaire
                FROM dbo.tblLotProduit WITH (UPDLOCK, ROWLOCK)
                WHERE lotProduitId = @lotProduitId
                  AND boutiqueId = @boutiqueId AND produitId = @produitId;

                IF @dcDispoLot IS NULL
                BEGIN
                    RAISERROR(N'uspMouvementStock : lot %d inconnu pour ce produit et cette boutique.', 16, 1, @lotProduitId);
                    ROLLBACK TRANSACTION;
                    RETURN;
                END;

                IF @dcDispoLot < @dcReste
                BEGIN
                    RAISERROR(N'uspMouvementStock : quantité insuffisante dans le lot %d.', 16, 1, @lotProduitId);
                    ROLLBACK TRANSACTION;
                    RETURN;
                END;

                UPDATE dbo.tblLotProduit
                SET dcQuantiteRestante = dcQuantiteRestante - @dcReste
                WHERE lotProduitId = @lotProduitId;

                INSERT dbo.tblMouvementStock (boutiqueId, produitId, lotProduitId, typeMouvementStockId,
                                              dcQuantite, dcStockAvant, dcStockApres, dcPrixUnitaire,
                                              vcTypeReference, referenceId, userId, vcCommentaire)
                VALUES (@boutiqueId, @produitId, @lotProduitId, @typeMouvementStockId,
                        -@dcReste, @dcStock, @dcStock - @dcReste, @dcCoutLot,
                        @vcTypeReference, @referenceId, @userId, @vcCommentaire);

                SET @dcStock = @dcStock - @dcReste;
                SET @dcReste = 0;
            END
            ELSE
            BEGIN
                SELECT @dcTotalLots = SUM(dcQuantiteRestante)
                FROM dbo.tblLotProduit
                WHERE boutiqueId = @boutiqueId AND produitId = @produitId
                  AND btActif = 1 AND dcQuantiteRestante > 0;

                -- Produit suivi par lot : allocation FEFO, un mouvement par lot
                IF ISNULL(@dcTotalLots, 0) > 0
                BEGIN
                    IF @dcTotalLots < @dcReste
                    BEGIN
                        RAISERROR(N'uspMouvementStock : les lots disponibles ne couvrent pas la quantité demandée.', 16, 1);
                        ROLLBACK TRANSACTION;
                        RETURN;
                    END;

                    WHILE @dcReste > 0
                    BEGIN
                        SELECT TOP (1) @lotCourant = lotProduitId, @dcDispoLot = dcQuantiteRestante,
                               @dcCoutLot = dcPrixAchatUnitaire
                        FROM dbo.tblLotProduit WITH (UPDLOCK, ROWLOCK)
                        WHERE boutiqueId = @boutiqueId AND produitId = @produitId
                          AND btActif = 1 AND dcQuantiteRestante > 0
                        ORDER BY dtPeremption, dtReception, lotProduitId;

                        SET @dcPrise = CASE WHEN @dcDispoLot >= @dcReste THEN @dcReste ELSE @dcDispoLot END;

                        UPDATE dbo.tblLotProduit
                        SET dcQuantiteRestante = dcQuantiteRestante - @dcPrise
                        WHERE lotProduitId = @lotCourant;

                        INSERT dbo.tblMouvementStock (boutiqueId, produitId, lotProduitId, typeMouvementStockId,
                                                      dcQuantite, dcStockAvant, dcStockApres, dcPrixUnitaire,
                                                      vcTypeReference, referenceId, userId, vcCommentaire)
                        VALUES (@boutiqueId, @produitId, @lotCourant, @typeMouvementStockId,
                                -@dcPrise, @dcStock, @dcStock - @dcPrise, @dcCoutLot,
                                @vcTypeReference, @referenceId, @userId, @vcCommentaire);

                        SET @dcStock = @dcStock - @dcPrise;
                        SET @dcReste = @dcReste - @dcPrise;
                    END;
                END
                -- Produit non suivi par lot : un seul mouvement
                ELSE
                BEGIN
                    -- Produit sans lot : le coût sorti est le coût moyen du produit.
                    SELECT @dcCoutMoyen = dcPrixAchatMoyen FROM dbo.tblProduit
                    WHERE boutiqueId = @boutiqueId AND produitId = @produitId;

                    INSERT dbo.tblMouvementStock (boutiqueId, produitId, lotProduitId, typeMouvementStockId,
                                                  dcQuantite, dcStockAvant, dcStockApres, dcPrixUnitaire,
                                                  vcTypeReference, referenceId, userId, vcCommentaire)
                    VALUES (@boutiqueId, @produitId, NULL, @typeMouvementStockId,
                            -@dcReste, @dcStock, @dcStock - @dcReste, @dcCoutMoyen,
                            @vcTypeReference, @referenceId, @userId, @vcCommentaire);

                    SET @dcStock = @dcStock - @dcReste;
                    SET @dcReste = 0;
                END;
            END;
        END;

        /* ----- 4. Stock mis à jour une seule fois, en fin de transaction ----- */
        UPDATE dbo.tblStockBoutique
        SET dcQuantiteDisponible = @dcStock,
            dtLastUpdate      = SYSUTCDATETIME()
        WHERE boutiqueId = @boutiqueId AND produitId = @produitId;

        COMMIT TRANSACTION;

        SELECT @dcStock AS dcQuantiteDisponible;
    END TRY
    BEGIN CATCH
        IF XACT_STATE() <> 0 ROLLBACK TRANSACTION;
        THROW;
    END CATCH;
END;

GO
/****** Objet : StoredProcedure [dbo].[uspObtenirContexteUtilisateur] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspObtenirContexteUtilisateur]
    @utilisateurId INT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0) = SYSUTCDATETIME();

    /* =====================================================
       1. VALIDATION DE L'UTILISATEUR
       ===================================================== */

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
    BEGIN
        THROW 51004,
            N'L''identifiant de l''utilisateur est invalide.',
            1;
    END;

    IF NOT EXISTS (
        SELECT 1
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @utilisateurId
          AND btActif = 1
    )
    BEGIN
        THROW 51005,
            N'Utilisateur inexistant ou désactivé.',
            1;
    END;

    /* =====================================================
       2. VERIFICATION DE L'APPARTENANCE A UNE ENTREPRISE

       Un utilisateur ordinaire ne doit appartenir
       qu'à une seule entreprise active.
       ===================================================== */

    IF (
        SELECT COUNT(*)
        FROM dbo.tblUtilisateurEntreprise
        WHERE utilisateurId = @utilisateurId
          AND btActif = 1
          AND dtFin IS NULL
    ) > 1
    BEGIN
        THROW 51006,
            N'L''utilisateur possède plusieurs affectations actives à des entreprises.',
            1;
    END;

    /* =====================================================
       RECORDSET 1 : ENTREPRISE ET ROLE
       ===================================================== */

    SELECT
        ue.utilisateurEntrepriseId,
        ue.utilisateurId,
        ue.entrepriseId,
        e.vcNomEntreprise,
        r.roleId,
        r.vcCode AS vcCodeRole,
        r.vcRole

    FROM dbo.tblUtilisateurEntreprise AS ue

    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId

    WHERE ue.utilisateurId = @utilisateurId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= @dtMaintenant
      AND e.btActif = 1
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND (
          r.entrepriseId IS NULL
          OR r.entrepriseId = ue.entrepriseId
      );

    /* =====================================================
       RECORDSET 2 : BOUTIQUES AUTORISEES
       ===================================================== */

    SELECT
        ub.utilisateurBoutiqueId,
        b.boutiqueId,
        b.entrepriseId,
        b.vcNomBoutique,
        b.vcCodeBoutique,
        r.roleId,
        r.vcCode AS vcCodeRole

    FROM dbo.tblUtilisateurBoutique AS ub

    INNER JOIN dbo.tblBoutique AS b
        ON b.boutiqueId = ub.boutiqueId

    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = b.entrepriseId

    INNER JOIN dbo.tblUtilisateurEntreprise AS ue
        ON ue.utilisateurId = ub.utilisateurId
       AND ue.entrepriseId = b.entrepriseId

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId

    WHERE ub.utilisateurId = @utilisateurId
      AND ub.btActif = 1
      AND ub.dtFin IS NULL
      AND ub.dtDebut <= @dtMaintenant
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= @dtMaintenant
      AND b.btActif = 1
      AND e.btActif = 1
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND (
          r.entrepriseId IS NULL
          OR r.entrepriseId = ue.entrepriseId
      )

    ORDER BY b.vcNomBoutique;

    /* =====================================================
       RECORDSET 3 : ROLES GLOBAUX DE LA PLATEFORME

       Le SUPER_ADMIN est identifié exclusivement
       à partir de tblUtilisateurRoleGlobal.
       ===================================================== */

    SELECT
        r.roleId,
        r.vcCode AS vcCodeRoleGlobal,
        r.vcRole,
        urg.utilisateurRoleGlobalId,
        urg.utilisateurId,
        urg.dtAttribution,
        r.btPlateforme,

        CAST(
            CASE
                WHEN r.vcCode = 'SUPER_ADMIN'
                THEN 1
                ELSE 0
            END
            AS BIT
        ) AS estEditeur

    FROM dbo.tblUtilisateurRoleGlobal AS urg

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = urg.roleId

    WHERE urg.utilisateurId = @utilisateurId
      AND urg.btActif = 1
      AND urg.dtFin IS NULL
      AND urg.dtAttribution <= @dtMaintenant
      AND r.btActif = 1
      AND r.btPlateforme = 1
      AND r.entrepriseId IS NULL

    ORDER BY
        CASE
            WHEN r.vcCode = 'SUPER_ADMIN' THEN 0
            ELSE 1
        END,
        r.roleId;

    /* =====================================================
       RECORDSET 4 : PERMISSIONS

       Union des permissions d'entreprise
       et des permissions de plateforme.

       Le périmètre de chaque permission est conservé.
       ===================================================== */

    /* Permissions d'entreprise */

    SELECT
        ue.entrepriseId,
        r.roleId,
        p.permissionId,
        p.vcCode AS vcCodePermission,
        p.vcPermission,
        p.vcModule,
        CAST(0 AS BIT) AS btPlateforme

    FROM dbo.tblUtilisateurEntreprise AS ue

    INNER JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = ue.entrepriseId

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = ue.roleId

    INNER JOIN dbo.tblRolePermission AS rp
        ON rp.roleId = r.roleId

    INNER JOIN dbo.tblRefPermission AS p
        ON p.permissionId = rp.permissionId

    WHERE ue.utilisateurId = @utilisateurId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND ue.dtAttribution <= @dtMaintenant
      AND e.btActif = 1
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND p.btActif = 1
      AND (
          r.entrepriseId IS NULL
          OR r.entrepriseId = ue.entrepriseId
      )

    UNION

    /* Permissions globales de la plateforme */

    SELECT
        CAST(NULL AS INT) AS entrepriseId,
        r.roleId,
        p.permissionId,
        p.vcCode AS vcCodePermission,
        p.vcPermission,
        p.vcModule,
        CAST(1 AS BIT) AS btPlateforme

    FROM dbo.tblUtilisateurRoleGlobal AS urg

    INNER JOIN dbo.tblRefRole AS r
        ON r.roleId = urg.roleId

    INNER JOIN dbo.tblRolePermission AS rp
        ON rp.roleId = r.roleId

    INNER JOIN dbo.tblRefPermission AS p
        ON p.permissionId = rp.permissionId

    WHERE urg.utilisateurId = @utilisateurId
      AND urg.btActif = 1
      AND urg.dtFin IS NULL
      AND urg.dtAttribution <= @dtMaintenant
      AND r.btActif = 1
      AND r.btPlateforme = 1
      AND r.entrepriseId IS NULL
      AND p.btActif = 1

    ORDER BY
        btPlateforme DESC,
        vcModule,
        vcCodePermission;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspObtenirUtilisateurParId] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE PROCEDURE [dbo].[uspObtenirUtilisateurParId]
    @utilisateurId INT
AS
BEGIN
    SET NOCOUNT ON;

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
    BEGIN
        THROW 51003,
            N'Identifiant utilisateur invalide.',
            1;
    END;

    SELECT
        utilisateurId,
        vcNom,
        vcPrenom,
        vcEmail,
        vcTelephone,
        vcAdresse,
        btActif,
        dtDerniereConnexion,
        dtCreation,
        dtLastUpdate
    FROM dbo.tblUtilisateur
    WHERE utilisateurId = @utilisateurId;
END;

GO
/****** Objet : StoredProcedure [dbo].[uspRechercherInscriptionEnAttente] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspRechercherInscriptionEnAttente]
    @utilisateurId INT
AS
BEGIN
    SET NOCOUNT ON;

    DECLARE @statutInscriptionId INT;

    /* =====================================================
       1. VALIDATION DE L'IDENTIFIANT UTILISATEUR
       ===================================================== */

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
        THROW 51110,
            N'L''identifiant de l''utilisateur est obligatoire.',
            1;

    /* =====================================================
       2. RECUPERATION DU STATUT EN_ATTENTE
       ===================================================== */

    SELECT
        @statutInscriptionId = refValeurId

    FROM dbo.tblRefValeur

    WHERE vcDomaine = 'STATUT_INSCRIPTION'
      AND vcCode = 'EN_ATTENTE'
      AND btActif = 1;

    IF @statutInscriptionId IS NULL
        THROW 51111,
            N'Le statut EN_ATTENTE des inscriptions est introuvable.',
            1;

    /* =====================================================
       3. RECHERCHE DE LA DERNIERE DEMANDE EN ATTENTE

       Seules les demandes non encore traitées
       sont retournées.
       ===================================================== */

    SELECT TOP (1)

        i.inscriptionId,
        i.utilisateurId,
        i.entrepriseId,
        i.vcNomEntrepriseDemandee,

        COALESCE(
            e.vcNomEntreprise,
            i.vcNomEntrepriseDemandee
        ) AS vcNomEntreprise,

        i.statutInscriptionId,

        rv.vcCode AS vcCodeStatut,
        rv.vcLibelle AS vcStatut,

        i.dtCreation,

        CASE
            WHEN i.entrepriseId IS NULL
                THEN 'CREATION_ENTREPRISE'
            ELSE 'RATTACHEMENT_ENTREPRISE'
        END AS vcTypeInscription

    FROM dbo.tblInscription AS i

    INNER JOIN dbo.tblRefValeur AS rv
        ON rv.refValeurId = i.statutInscriptionId
       AND rv.vcDomaine = 'STATUT_INSCRIPTION'

    LEFT JOIN dbo.tblEntreprise AS e
        ON e.entrepriseId = i.entrepriseId

    WHERE i.utilisateurId = @utilisateurId
      AND i.statutInscriptionId = @statutInscriptionId
      AND i.traiteParUserId IS NULL

    ORDER BY
        i.dtCreation DESC,
        i.inscriptionId DESC;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspRechercherUtilisateurParIdentifiant] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE PROCEDURE [dbo].[uspRechercherUtilisateurParIdentifiant]
    @vcEmail VARCHAR(100) = NULL,
    @vcTelephone VARCHAR(20) = NULL
AS
BEGIN
    SET NOCOUNT ON;

    SET @vcEmail = NULLIF(
        LOWER(LTRIM(RTRIM(@vcEmail))), ''
    );

    SET @vcTelephone = NULLIF(
        LTRIM(RTRIM(@vcTelephone)), ''
    );

    IF (
        @vcEmail IS NULL
        AND @vcTelephone IS NULL
    )
    OR (
        @vcEmail IS NOT NULL
        AND @vcTelephone IS NOT NULL
    )
    BEGIN
        THROW 51001,
            N'Un seul identifiant de connexion est requis.',
            1;
    END;

    SELECT
        utilisateurId,
        vcNom,
        vcPrenom,
        vcEmail,
        vcTelephone,
        vcMotDePasseHash,
        vcAdresse,
        btActif,
        dtDerniereConnexion,
        dtCreation,
        dtLastUpdate
    FROM dbo.tblUtilisateur
    WHERE
        (
            @vcEmail IS NOT NULL
            AND vcEmail = @vcEmail
        )
        OR
        (
            @vcTelephone IS NOT NULL
            AND vcTelephone = @vcTelephone
        );
END;

GO
/****** Objet : StoredProcedure [dbo].[uspReinitialiserMotDePasse] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspReinitialiserMotDePasse]
    @utilisateurId INT,
    @vcEmail VARCHAR(100),
    @vcAncienMotDePasseHash VARCHAR(255),
    @vcNouveauMotDePasseHash VARCHAR(255)
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @vcMotDePasseActuelHash VARCHAR(255);
    DECLARE @vcEmailActuel VARCHAR(100);
    DECLARE @btUtilisateurActif BIT;
    DECLARE @dtMaintenant DATETIME2(0);

    /* =====================================================
       1. NETTOYAGE DES PARAMETRES
       ===================================================== */

    SET @vcEmail =
        NULLIF(LOWER(LTRIM(RTRIM(@vcEmail))), '');

    /* =====================================================
       2. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
        THROW 51190,
            N'L''identifiant de l''utilisateur est obligatoire.',
            1;

    IF @vcEmail IS NULL
        THROW 51191,
            N'L''adresse email est obligatoire.',
            1;

    IF @vcAncienMotDePasseHash IS NULL
       OR LEN(@vcAncienMotDePasseHash) = 0
        THROW 51192,
            N'L''empreinte actuelle est obligatoire.',
            1;

    IF @vcNouveauMotDePasseHash IS NULL
       OR LEN(@vcNouveauMotDePasseHash) <> 60
       OR LEFT(@vcNouveauMotDePasseHash, 4)
          NOT IN ('$2a$', '$2b$', '$2y$')
        THROW 51193,
            N'La nouvelle empreinte bcrypt est invalide.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* =================================================
           3. RECUPERATION ET VERROUILLAGE DU COMPTE
           ================================================= */

        SELECT
            @vcMotDePasseActuelHash = vcMotDePasseHash,
            @vcEmailActuel = vcEmail,
            @btUtilisateurActif = btActif

        FROM dbo.tblUtilisateur
            WITH (UPDLOCK, HOLDLOCK)

        WHERE utilisateurId = @utilisateurId;

        /* =================================================
           4. VERIFICATION DU COMPTE
           ================================================= */

        IF @btUtilisateurActif IS NULL
           OR @btUtilisateurActif = 0
            THROW 51194,
                N'La demande de réinitialisation est invalide.',
                1;

        /* =================================================
           5. VERIFICATION DE L'ADRESSE EMAIL

           Le lien devient invalide si l'adresse email
           actuelle ne correspond plus à celle du jeton.
           ================================================= */

        IF @vcEmailActuel IS NULL
           OR LOWER(@vcEmailActuel) <> @vcEmail
            THROW 51195,
                N'La demande de réinitialisation est invalide.',
                1;

        /* =================================================
           6. VERIFICATION DE L'EMPREINTE ACTUELLE

           Empêche la réutilisation du lien après une
           première modification du mot de passe.
           ================================================= */

        IF CONVERT(
                VARBINARY(255),
                @vcMotDePasseActuelHash
           )
           <>
           CONVERT(
                VARBINARY(255),
                @vcAncienMotDePasseHash
           )
            THROW 51196,
                N'Le lien de réinitialisation n''est plus valide.',
                1;

        /* =================================================
           7. VERIFICATION DE LA NOUVELLE EMPREINTE
           ================================================= */

        IF CONVERT(
                VARBINARY(255),
                @vcMotDePasseActuelHash
           )
           =
           CONVERT(
                VARBINARY(255),
                @vcNouveauMotDePasseHash
           )
            THROW 51197,
                N'La nouvelle empreinte doit être différente de l''ancienne.',
                1;

        /* =================================================
           8. REINITIALISATION DU MOT DE PASSE
           ================================================= */

        UPDATE dbo.tblUtilisateur
        SET
            vcMotDePasseHash = @vcNouveauMotDePasseHash,
            dtLastUpdate = @dtMaintenant

        WHERE utilisateurId = @utilisateurId;

        /* =================================================
           9. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           10. RETOUR DU RESULTAT
           ================================================= */

        SELECT
            @utilisateurId AS utilisateurId,
            CAST(1 AS BIT) AS btMotDePasseReinitialise,
            @dtMaintenant AS dtModification,
            N'Mot de passe réinitialisé avec succès.'
                AS vcMessage;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        THROW;

    END CATCH;

END;

GO
/****** Objet : StoredProcedure [dbo].[uspTraiterInscriptionAdministrateur] Date de script : 26/11/2026 11:31:29 ******/
SET ANSI_NULLS ON
GO
SET QUOTED_IDENTIFIER ON
GO

CREATE   PROCEDURE [dbo].[uspTraiterInscriptionAdministrateur]
    @inscriptionId INT,
    @demandeurId INT,
    @btApprouve BIT,
    @vcCommentaire NVARCHAR(250) = NULL
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    DECLARE @dtMaintenant DATETIME2(0);
    DECLARE @utilisateurId INT;
    DECLARE @entrepriseId INT;
    DECLARE @vcNomEntrepriseDemandee VARCHAR(60);
    DECLARE @roleAdminId INT;

    DECLARE @statutEnAttenteId INT;
    DECLARE @statutApprouveId INT;
    DECLARE @statutRejeteId INT;
    DECLARE @statutActuelId INT;

    DECLARE @traiteParUserId INT;
    DECLARE @btUtilisateurActif BIT;
    DECLARE @btEntrepriseCreee BIT = 0;

    /* =====================================================
       1. VALIDATION DES PARAMETRES
       ===================================================== */

    IF @inscriptionId IS NULL OR @inscriptionId <= 0
        THROW 51090,
            N'L''identifiant de l''inscription est obligatoire.',
            1;

    IF @demandeurId IS NULL OR @demandeurId <= 0
        THROW 51091,
            N'L''identifiant du demandeur est obligatoire.',
            1;

    IF @btApprouve IS NULL
        THROW 51092,
            N'La décision est obligatoire.',
            1;

    SET @vcCommentaire =
        NULLIF(LTRIM(RTRIM(@vcCommentaire)), '');

    IF @btApprouve = 0 AND @vcCommentaire IS NULL
        THROW 51093,
            N'Le motif du rejet est obligatoire.',
            1;

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @dtMaintenant = SYSUTCDATETIME();

        /* =================================================
           2. VERIFICATION DES DROITS DU SUPER_ADMIN
           ================================================= */

        IF NOT EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateur AS u
                WITH (UPDLOCK, HOLDLOCK)

            INNER JOIN dbo.tblUtilisateurRoleGlobal AS urg
                WITH (HOLDLOCK)
                ON urg.utilisateurId = u.utilisateurId

            INNER JOIN dbo.tblRefRole AS r
                WITH (HOLDLOCK)
                ON r.roleId = urg.roleId

            WHERE u.utilisateurId = @demandeurId
              AND u.btActif = 1
              AND urg.btActif = 1
              AND urg.dtFin IS NULL
              AND urg.dtAttribution <= @dtMaintenant
              AND r.btActif = 1
              AND r.btPlateforme = 1
              AND r.entrepriseId IS NULL
              AND r.vcCode = 'SUPER_ADMIN'
        )
            THROW 51094,
                N'Seul un SUPER_ADMIN actif peut traiter une inscription.',
                1;

        /* =================================================
           3. RECUPERATION DES STATUTS D'INSCRIPTION
           ================================================= */

        SELECT
            @statutEnAttenteId = refValeurId
        FROM dbo.tblRefValeur
        WHERE vcDomaine = 'STATUT_INSCRIPTION'
          AND vcCode = 'EN_ATTENTE'
          AND btActif = 1;

        SELECT
            @statutApprouveId = refValeurId
        FROM dbo.tblRefValeur
        WHERE vcDomaine = 'STATUT_INSCRIPTION'
          AND vcCode = 'APPROUVE'
          AND btActif = 1;

        SELECT
            @statutRejeteId = refValeurId
        FROM dbo.tblRefValeur
        WHERE vcDomaine = 'STATUT_INSCRIPTION'
          AND vcCode = 'REJETE'
          AND btActif = 1;

        IF @statutEnAttenteId IS NULL
           OR @statutApprouveId IS NULL
           OR @statutRejeteId IS NULL
            THROW 51095,
                N'Les statuts d''inscription sont incomplets.',
                1;

        /* =================================================
           4. RECUPERATION ET VERROUILLAGE DE LA DEMANDE
           ================================================= */

        SELECT
            @utilisateurId = utilisateurId,
            @entrepriseId = entrepriseId,
            @vcNomEntrepriseDemandee =
                vcNomEntrepriseDemandee,
            @statutActuelId = statutInscriptionId,
            @traiteParUserId = traiteParUserId

        FROM dbo.tblInscription
            WITH (UPDLOCK, HOLDLOCK)

        WHERE inscriptionId = @inscriptionId;

        IF @utilisateurId IS NULL
            THROW 51096,
                N'Demande d''inscription introuvable.',
                1;

        IF @statutActuelId <> @statutEnAttenteId
           OR @traiteParUserId IS NOT NULL
            THROW 51097,
                N'Cette demande a déjà été traitée.',
                1;

        /* =================================================
           5. VERIFICATION DU COMPTE UTILISATEUR
           ================================================= */

        SELECT
            @btUtilisateurActif = btActif

        FROM dbo.tblUtilisateur
            WITH (UPDLOCK, HOLDLOCK)

        WHERE utilisateurId = @utilisateurId;

        IF @btUtilisateurActif IS NULL
            THROW 51098,
                N'Le compte utilisateur est introuvable.',
                1;

        IF @btUtilisateurActif = 1
            THROW 51099,
                N'Le compte associé à cette inscription est déjà actif.',
                1;

        /* Protection des utilisateurs de plateforme */

        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurRoleGlobal
                WITH (UPDLOCK, HOLDLOCK)
            WHERE utilisateurId = @utilisateurId
              AND btActif = 1
        )
            THROW 51100,
                N'Un utilisateur de plateforme ne peut pas être traité par cette inscription.',
                1;

        /* =================================================
           6. VERIFICATION DES AFFECTATIONS EXISTANTES

           Un utilisateur ordinaire appartient
           à une seule entreprise.
           ================================================= */

        IF EXISTS (
            SELECT 1
            FROM dbo.tblUtilisateurEntreprise
                WITH (UPDLOCK, HOLDLOCK)
            WHERE utilisateurId = @utilisateurId
              AND btActif = 1
        )
            THROW 51101,
                N'Cet utilisateur appartient déjà à une entreprise.',
                1;

        /* =================================================
           7. APPROBATION DE L'INSCRIPTION
           ================================================= */

        IF @btApprouve = 1
        BEGIN

            /* ---------------------------------------------
               7.1. RECUPERATION DU ROLE ADMIN
               --------------------------------------------- */

            SELECT
                @roleAdminId = roleId
            FROM dbo.tblRefRole
            WHERE vcCode = 'ADMIN'
              AND entrepriseId IS NULL
              AND btPlateforme = 0
              AND btActif = 1;

            IF @roleAdminId IS NULL
                THROW 51102,
                    N'Le rôle ADMIN est introuvable ou désactivé.',
                    1;

            /* ---------------------------------------------
               7.2. CREATION AUTOMATIQUE DE L'ENTREPRISE
               --------------------------------------------- */

            IF @entrepriseId IS NULL
            BEGIN

                IF @vcNomEntrepriseDemandee IS NULL
                    THROW 51103,
                        N'Le nom de l''entreprise est obligatoire.',
                        1;

                IF EXISTS (
                    SELECT 1
                    FROM dbo.tblEntreprise
                        WITH (UPDLOCK, HOLDLOCK)
                    WHERE vcNomEntreprise =
                        @vcNomEntrepriseDemandee
                )
                    THROW 51104,
                        N'Une entreprise porte déjà ce nom.',
                        1;

                INSERT INTO dbo.tblEntreprise (
                    vcNomEntreprise,
                    vcDevise,
                    btActif
                )
                VALUES (
                    @vcNomEntrepriseDemandee,
                    'GNF',
                    1
                );

                SET @entrepriseId =
                    CAST(SCOPE_IDENTITY() AS INT);

                SET @btEntrepriseCreee = 1;

                /* Initialisation des ressources
                   de la nouvelle entreprise */

                EXEC dbo.uspInitialiserEntreprise
                    @entrepriseId = @entrepriseId;

            END;

            /* ---------------------------------------------
               7.3. RATTACHEMENT A UNE ENTREPRISE EXISTANTE
               --------------------------------------------- */

            ELSE
            BEGIN

                IF NOT EXISTS (
                    SELECT 1
                    FROM dbo.tblEntreprise
                        WITH (UPDLOCK, HOLDLOCK)
                    WHERE entrepriseId = @entrepriseId
                      AND btActif = 1
                )
                    THROW 51105,
                        N'L''entreprise est introuvable ou désactivée.',
                        1;

            END;

            /* ---------------------------------------------
               7.4. ATTRIBUTION AUTOMATIQUE DU ROLE ADMIN
               --------------------------------------------- */

            INSERT INTO dbo.tblUtilisateurEntreprise (
                utilisateurId,
                entrepriseId,
                roleId,
                userId,
                dtAttribution,
                dtFin,
                btActif
            )
            VALUES (
                @utilisateurId,
                @entrepriseId,
                @roleAdminId,
                @demandeurId,
                @dtMaintenant,
                NULL,
                1
            );

            /* ---------------------------------------------
               7.5. ACTIVATION AUTOMATIQUE DU COMPTE ADMIN

               Conservation du mot de passe initial.
               --------------------------------------------- */

            UPDATE dbo.tblUtilisateur
            SET
                btActif = 1,
                dtLastUpdate = @dtMaintenant
            WHERE utilisateurId = @utilisateurId;

            /* ---------------------------------------------
               7.6. VALIDATION DEFINITIVE DE L'INSCRIPTION
               --------------------------------------------- */

            UPDATE dbo.tblInscription
            SET
                entrepriseId = @entrepriseId,
                vcNomEntrepriseDemandee = NULL,
                statutInscriptionId = @statutApprouveId,
                traiteParUserId = @demandeurId,
                vcCommentaire = @vcCommentaire
            WHERE inscriptionId = @inscriptionId;

        END;

        /* =================================================
           8. REJET DE L'INSCRIPTION

           Aucune entreprise créée.
           Aucun rôle attribué.
           Le compte reste désactivé.
           ================================================= */

        ELSE
        BEGIN

            UPDATE dbo.tblInscription
            SET
                statutInscriptionId = @statutRejeteId,
                traiteParUserId = @demandeurId,
                vcCommentaire = @vcCommentaire
            WHERE inscriptionId = @inscriptionId;

        END;

        /* =================================================
           9. VALIDATION DE LA TRANSACTION
           ================================================= */

        COMMIT TRANSACTION;

        /* =================================================
           10. RETOUR DU RESULTAT FINAL
           ================================================= */

        SELECT
            i.inscriptionId,
            i.utilisateurId,

            u.vcNom,
            u.vcPrenom,
            u.vcEmail,
            u.vcTelephone,
            u.btActif,

            i.entrepriseId,

            COALESCE(
                e.vcNomEntreprise,
                i.vcNomEntrepriseDemandee
            ) AS vcNomEntreprise,

            CASE
                WHEN @btApprouve = 1
                    THEN @roleAdminId
                ELSE NULL
            END AS roleId,

            CASE
                WHEN @btApprouve = 1
                    THEN 'ADMIN'
                ELSE NULL
            END AS vcCodeRole,

            @btEntrepriseCreee AS btEntrepriseCreee,
            @btApprouve AS btApprouve,

            i.statutInscriptionId,
            rv.vcCode AS vcCodeStatut,
            rv.vcLibelle AS vcStatut,

            i.traiteParUserId,
            i.vcCommentaire,
            i.dtCreation

        FROM dbo.tblInscription AS i

        INNER JOIN dbo.tblUtilisateur AS u
            ON u.utilisateurId = i.utilisateurId

        INNER JOIN dbo.tblRefValeur AS rv
            ON rv.refValeurId = i.statutInscriptionId
           AND rv.vcDomaine = 'STATUT_INSCRIPTION'

        LEFT JOIN dbo.tblEntreprise AS e
            ON e.entrepriseId = i.entrepriseId

        WHERE i.inscriptionId = @inscriptionId;

    END TRY

    BEGIN CATCH

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

        IF ERROR_NUMBER() IN (2601, 2627)
            THROW 51106,
                N'Une entreprise ou une affectation similaire existe déjà.',
                1;

        THROW;

    END CATCH;

END;

GO
node --check dal/storeAccessDAL.js
node --check middleware/storeAccess.js