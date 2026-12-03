USE [GestionsBoutiquesV3];
GO

SET NOCOUNT ON;
SET XACT_ABORT ON;

-- =====================================================
-- MODULE 08
-- TEST 12 : VERIFICATION TRANSACTIONNELLE
-- VERSION CORRIGEE
-- =====================================================

IF @@TRANCOUNT <> 0
    THROW 50000, 'Une transaction est deja ouverte.', 1;

DECLARE @AdminId INT = 18;
DECLARE @EntrepriseId INT = 2;
DECLARE @BoutiqueId INT = 13;

DECLARE @Hash VARCHAR(255) =
    '$2b$10$' + REPLICATE('A', 53);

DECLARE @Prefix VARCHAR(50) =
    'test12_' + REPLACE(
        CONVERT(VARCHAR(36), NEWID()), '-', ''
    );

DECLARE @Test INT = 1;
DECLARE @CodeRole VARCHAR(20);
DECLARE @Email VARCHAR(100);
DECLARE @UtilisateurId INT;

DECLARE @NbUtilisateur INT;
DECLARE @NbEntreprise INT;
DECLARE @NbBoutique INT;

DECLARE @NbUtilisateurApres INT;
DECLARE @NbEntrepriseApres INT;
DECLARE @NbBoutiqueApres INT;

DECLARE @TransactionAvant INT;
DECLARE @TransactionApresProcedure INT;
DECLARE @TransactionFinale INT;

-- CORRECTION : capture independante de XACT_STATE.

DECLARE @EtatTransactionFinal INT;
DECLARE @Verdict VARCHAR(20);

DECLARE @Erreur INT;
DECLARE @Message NVARCHAR(4000);

DECLARE @Resultats TABLE (
    Test VARCHAR(10),
    RoleTeste VARCHAR(20),
    UtilisateurId INT,

    UtilisateurAvantRollback INT,
    EntrepriseAvantRollback INT,
    BoutiqueAvantRollback INT,

    UtilisateurApresRollback INT,
    EntrepriseApresRollback INT,
    BoutiqueApresRollback INT,

    TransactionAvantProcedure INT,
    TransactionApresProcedure INT,
    TransactionFinale INT,
    EtatTransactionFinal INT,

    Erreur INT,
    Resultat VARCHAR(20),
    Message NVARCHAR(4000)
);

-- =====================================================
-- 1. VERIFICATION DES PRECONDITIONS
-- =====================================================

IF NOT EXISTS (
    SELECT 1
    FROM dbo.tblUtilisateur u
    INNER JOIN dbo.tblUtilisateurEntreprise ue
        ON ue.utilisateurId = u.utilisateurId
    INNER JOIN dbo.tblRefRole r
        ON r.roleId = ue.roleId
    INNER JOIN dbo.tblEntreprise e
        ON e.entrepriseId = ue.entrepriseId
    WHERE u.utilisateurId = @AdminId
      AND u.btActif = 1
      AND ue.entrepriseId = @EntrepriseId
      AND ue.btActif = 1
      AND ue.dtFin IS NULL
      AND r.vcCode = 'ADMIN'
      AND r.btActif = 1
      AND r.btPlateforme = 0
      AND e.btActif = 1
)
    THROW 50001, 'Administrateur invalide.', 1;

IF NOT EXISTS (
    SELECT 1
    FROM dbo.tblBoutique
    WHERE boutiqueId = @BoutiqueId
      AND entrepriseId = @EntrepriseId
      AND btActif = 1
)
    THROW 50002, 'Boutique invalide.', 1;

PRINT 'PRECONDITIONS : OK';

-- =====================================================
-- 2. EXECUTION DES TESTS
-- =====================================================

WHILE @Test <= 2
BEGIN

    SET @UtilisateurId = NULL;

    SET @NbUtilisateur = 0;
    SET @NbEntreprise = 0;
    SET @NbBoutique = 0;

    SET @NbUtilisateurApres = NULL;
    SET @NbEntrepriseApres = NULL;
    SET @NbBoutiqueApres = NULL;

    SET @TransactionAvant = NULL;
    SET @TransactionApresProcedure = NULL;
    SET @TransactionFinale = NULL;
    SET @EtatTransactionFinal = NULL;

    SET @Erreur = 0;
    SET @Verdict = 'ECHEC';
    SET @Message = N'Test transactionnel conforme.';

    SET @CodeRole =
        CASE
            WHEN @Test = 1 THEN 'MANAGER'
            ELSE 'CAISSIER'
        END;

    SET @Email =
        @Prefix + '_' + CAST(@Test AS VARCHAR(2))
        + '@example.com';

    BEGIN TRY

        BEGIN TRANSACTION;

        SET @TransactionAvant = @@TRANCOUNT;

        -- =============================================
        -- TEST 12A : GERANT
        -- =============================================

        IF @Test = 1
        BEGIN

            EXEC dbo.uspCreerGerant
                @demandeurId = @AdminId,
                @entrepriseId = @EntrepriseId,
                @boutiqueId = @BoutiqueId,
                @vcNom = 'TEST12A',
                @vcPrenom = 'Gerant',
                @vcMotDePasseHash = @Hash,
                @vcEmail = @Email;

        END;

        -- =============================================
        -- TEST 12B : CAISSIER
        -- =============================================

        IF @Test = 2
        BEGIN

            EXEC dbo.uspCreerCaissier
                @demandeurId = @AdminId,
                @boutiqueId = @BoutiqueId,
                @vcNom = 'TEST12B',
                @vcPrenom = 'Caissier',
                @vcMotDePasseHash = @Hash,
                @vcEmail = @Email;

        END;

        SET @TransactionApresProcedure = @@TRANCOUNT;

        IF @TransactionApresProcedure <> @TransactionAvant
            THROW 50003,
                'Transaction externe modifiee.',
                1;

        -- =============================================
        -- VERIFICATION DES INSERTIONS
        -- =============================================

        SELECT @UtilisateurId = utilisateurId
        FROM dbo.tblUtilisateur
        WHERE vcEmail = @Email;

        IF @UtilisateurId IS NULL
            THROW 50004, 'Utilisateur introuvable.', 1;

        SELECT @NbUtilisateur = COUNT(*)
        FROM dbo.tblUtilisateur
        WHERE utilisateurId = @UtilisateurId
          AND btActif = 1;

        SELECT @NbEntreprise = COUNT(*)
        FROM dbo.tblUtilisateurEntreprise ue
        INNER JOIN dbo.tblRefRole r
            ON r.roleId = ue.roleId
        WHERE ue.utilisateurId = @UtilisateurId
          AND ue.entrepriseId = @EntrepriseId
          AND ue.btActif = 1
          AND ue.dtFin IS NULL
          AND ue.userId = @AdminId
          AND r.vcCode = @CodeRole;

        SELECT @NbBoutique = COUNT(*)
        FROM dbo.tblUtilisateurBoutique
        WHERE utilisateurId = @UtilisateurId
          AND boutiqueId = @BoutiqueId
          AND attribueParUserId = @AdminId
          AND btActif = 1
          AND dtFin IS NULL;

        IF @NbUtilisateur <> 1
           OR @NbEntreprise <> 1
           OR @NbBoutique <> 1
            THROW 50005,
                'Insertions non conformes.',
                1;

        IF (
            SELECT COUNT(*)
            FROM dbo.tblUtilisateurEntreprise
            WHERE utilisateurId = @UtilisateurId
        ) <> 1
            THROW 50006,
                'Rattachements entreprise supplementaires.',
                1;

        IF (
            SELECT COUNT(*)
            FROM dbo.tblUtilisateurBoutique
            WHERE utilisateurId = @UtilisateurId
        ) <> 1
            THROW 50007,
                'Affectations boutique supplementaires.',
                1;

        -- Annulation volontaire.

        ROLLBACK TRANSACTION;

    END TRY

    BEGIN CATCH

        SET @Erreur = ERROR_NUMBER();
        SET @Message = ERROR_MESSAGE();

        IF XACT_STATE() <> 0
            ROLLBACK TRANSACTION;

    END CATCH;

    -- =================================================
    -- 3. VERIFICATION APRES ROLLBACK
    -- =================================================

    SELECT @NbUtilisateurApres = COUNT(*)
    FROM dbo.tblUtilisateur
    WHERE vcEmail = @Email;

    IF @UtilisateurId IS NOT NULL
    BEGIN

        SELECT @NbEntrepriseApres = COUNT(*)
        FROM dbo.tblUtilisateurEntreprise
        WHERE utilisateurId = @UtilisateurId;

        SELECT @NbBoutiqueApres = COUNT(*)
        FROM dbo.tblUtilisateurBoutique
        WHERE utilisateurId = @UtilisateurId;

    END;

    -- =================================================
    -- 4. CORRECTION PRINCIPALE
    -- Capturer les valeurs AVANT INSERT.
    -- =================================================

    SET @TransactionFinale = @@TRANCOUNT;
    SET @EtatTransactionFinal = XACT_STATE();

    IF @Erreur = 0
       AND @UtilisateurId IS NOT NULL
       AND @NbUtilisateur = 1
       AND @NbEntreprise = 1
       AND @NbBoutique = 1
       AND @NbUtilisateurApres = 0
       AND @NbEntrepriseApres = 0
       AND @NbBoutiqueApres = 0
       AND @TransactionAvant = 1
       AND @TransactionApresProcedure = 1
       AND @TransactionFinale = 0
       AND @EtatTransactionFinal = 0
    BEGIN

        SET @Verdict = 'REUSSI';

    END
    ELSE
    BEGIN

        SET @Verdict = 'ECHEC';

        IF @Erreur = 0
            SET @Message =
                N'Une condition de verification est non conforme.';

    END;

    -- =================================================
    -- 5. ENREGISTREMENT DU RESULTAT
    -- Aucune evaluation de XACT_STATE dans INSERT.
    -- =================================================

    INSERT INTO @Resultats
    VALUES (
        '12' + CHAR(64 + @Test),
        @CodeRole,
        @UtilisateurId,

        @NbUtilisateur,
        @NbEntreprise,
        @NbBoutique,

        @NbUtilisateurApres,
        @NbEntrepriseApres,
        @NbBoutiqueApres,

        @TransactionAvant,
        @TransactionApresProcedure,
        @TransactionFinale,
        @EtatTransactionFinal,

        @Erreur,
        @Verdict,
        @Message
    );

    IF @NbUtilisateurApres > 0
       OR @NbEntrepriseApres > 0
       OR @NbBoutiqueApres > 0
       OR @TransactionFinale <> 0
       OR @EtatTransactionFinal <> 0
        BREAK;

    SET @Test = @Test + 1;

END;

-- =====================================================
-- 6. RESULTATS DETAILLES
-- =====================================================

SELECT *
FROM @Resultats
ORDER BY Test;

-- =====================================================
-- 7. BILAN GENERAL
-- =====================================================

SELECT
    2 AS NombreTestsPrevus,

    COUNT(*) AS NombreTestsExecutes,

    SUM(
        CASE WHEN Resultat = 'REUSSI'
             THEN 1 ELSE 0 END
    ) AS TestsReussis,

    SUM(
        CASE WHEN Resultat = 'ECHEC'
             THEN 1 ELSE 0 END
    ) AS TestsEchoues,

    CAST(
        100.0 * SUM(
            CASE WHEN Resultat = 'REUSSI'
                 THEN 1 ELSE 0 END
        ) / 2
        AS DECIMAL(5, 2)
    ) AS PourcentageReussite

FROM @Resultats;

-- =====================================================
-- 8. VERIFICATION FINALE
-- =====================================================

SELECT COUNT(*) AS UtilisateursTestRestants
FROM dbo.tblUtilisateur
WHERE LEFT(vcEmail, LEN(@Prefix)) = @Prefix;

SELECT
    @@TRANCOUNT AS TransactionsOuvertes,
    XACT_STATE() AS EtatTransaction;

GO