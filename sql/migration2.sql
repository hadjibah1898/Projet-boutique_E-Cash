USE [GestionsBoutiquesV3];
GO

/* =====================================================
   1. VERIFICATION DE LA BASE DE L'APPLICATION
   ===================================================== */

CREATE OR ALTER PROCEDURE dbo.uspVerifierBaseApplication
AS
BEGIN
    SET NOCOUNT ON;

    SELECT DB_NAME() AS vcNomBase;
END;
GO

/* =====================================================
   2. CONTEXTE COMPLET D'AUTHENTIFICATION

   Resultat 1 : profil et empreinte du mot de passe.
   Resultat 2 : entreprise et role.
   Resultat 3 : boutiques autorisees.
   Resultat 4 : roles globaux.
   Resultat 5 : permissions.

   Procedure interne reservee au backend.
   ===================================================== */

CREATE OR ALTER PROCEDURE dbo.uspObtenirContexteAuthentification
    @utilisateurId INT
AS
BEGIN
    SET NOCOUNT ON;
    SET XACT_ABORT ON;

    /* Validation du parametre. */

    IF @utilisateurId IS NULL OR @utilisateurId <= 0
    BEGIN
        THROW 51004,
            N'Identifiant utilisateur invalide.',
            1;
    END;

    /* Verification du compte actif. */

    IF NOT EXISTS
    (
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

    /* Resultat 1 : profil et identifiants internes. */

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
    WHERE utilisateurId = @utilisateurId
      AND btActif = 1;

    /* Resultats 2 a 5 : contexte et habilitations. */

    EXEC dbo.uspObtenirContexteUtilisateur
        @utilisateurId = @utilisateurId;

END;
GO