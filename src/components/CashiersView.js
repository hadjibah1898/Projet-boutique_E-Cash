
/**
 * @file CashiersView.js
 * @description Vue de gestion des caissiers par le Gérant.
 */

import React, { useState, useEffect, useCallback } from 'react';
import {
  Button,
  Form,
  Modal,
  Alert,
  Spinner,
  Badge,
  Card,
  Table
} from 'react-bootstrap';

import { authAPI } from '../services/api';

/**
 * Formate la date de création provenant de MongoDB ou SQL Server.
 * Ne jamais afficher "Invalid Date".
 */
const formatCreationDate = (cashier) => {
  const value =
    cashier?.dtCreatedAt ??
    cashier?.createdAt ??
    cashier?.dateCreation ??
    null;

  if (!value) {
    return 'Non renseignée';
  }

  const date = new Date(value);

  if (Number.isNaN(date.getTime())) {
    return 'Non renseignée';
  }

  return date.toLocaleDateString('fr-FR', {
    day: '2-digit',
    month: '2-digit',
    year: 'numeric'
  });
};

const CashiersView = () => {
  const [cashiers, setCashiers] = useState([]);
  const [loading, setLoading] = useState(true);

  const [showModal, setShowModal] = useState(false);
  const editMode = false;

  const [formData, setFormData] = useState({
    nom: '',
    prenom: '',
    email: '',
    password: ''
  });

  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [submitLoading, setSubmitLoading] = useState(false);


  const boutiqueId = localStorage.getItem('storeId') || localStorage.getItem('boutiqueId');

  // =====================================================
  // CHARGEMENT DES CAISSIERS
  // =====================================================

  const fetchCashiers = useCallback(async () => {
    try {
      setLoading(true);

      const res = await authAPI.getUsers({});
      const data = res?.data ?? res;
      if (!Array.isArray(data)) throw new Error("Format de liste invalide.");

      const cashiersList = Array.isArray(data)
        ? data.filter((u) => {
            const userBoutiqueId = u.storeId ?? u.boutique?._id;

            return (
              ['CASHIER', 'CAISSIER'].includes(String(u.roleCode || u.role).toUpperCase()) &&
              userBoutiqueId &&
              userBoutiqueId.toString() === boutiqueId
            );
          })
        : [];



      setCashiers(cashiersList);
    } catch (err) {
      console.error('Erreur chargement caissiers:', err);

      setCashiers([]);
      setError(
        err.response?.data?.message ||
        err.message || 'Erreur lors du chargement des caissiers.'
      );
    } finally {
      setLoading(false);
    }
  }, [boutiqueId]);

  useEffect(() => {
    fetchCashiers();
  }, [fetchCashiers]);

  // =====================================================
  // MODALE CRÉATION / MODIFICATION
  // =====================================================

  const handleOpenModal = () => {
    setError('');
    setFormData({nom: '', prenom: '', email: '', password: ''});
    setShowModal(true);
  };

  const handleCloseModal = () => {
    setShowModal(false);


    setFormData({
      nom: '',
      prenom: '',
      email: '',
      password: ''
    });
  };

  // =====================================================
  // CRÉATION / MODIFICATION
  // =====================================================

  const handleSubmit = async (e) => {
    e.preventDefault();

    if (!boutiqueId) {
      setError(
        "Erreur : Votre compte gérant n'est pas rattaché à une boutique."
      );
      return;
    }

    if (submitLoading) return;
    setSubmitLoading(true);
    setError('');

    try {
      await authAPI.createCashier({
        nom: formData.nom.trim(),
        prenom: formData.prenom.trim(),
        email: formData.email.trim(),
        password: formData.password
      });
      setSuccessMessage('Caissier créé avec succès !');

      handleCloseModal();

      await fetchCashiers();

      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {


      const errorMsg =
        err.response?.data?.message ||
        err.message ||
        (
          editMode
            ? 'Erreur lors de la modification du caissier.'
            : 'Erreur lors de la création du caissier.'
        );

      setError(`Détails: ${errorMsg}`);
    } finally {
      setSubmitLoading(false);
    }
  };

  // =====================================================
  // CHARGEMENT
  // =====================================================

  if (loading) {
    return (
      <div className="text-center p-5">
        <Spinner
          animation="border"
          variant="primary"
          style={{
            width: '3rem',
            height: '3rem'
          }}
        />
      </div>
    );
  }

  // =====================================================
  // INTERFACE
  // =====================================================

  return (
    <div className="p-4">

      {/* EN-TÊTE */}

      <div className="d-flex justify-content-between align-items-center mb-4">
        <div>
          <h3 className="fw-bold mb-1">
            Gestion des Caissiers
          </h3>

          <p className="text-muted mb-0">
            Créez et gérez les comptes caissiers de votre boutique
          </p>
        </div>

        <Button
          variant="primary"
          onClick={() => handleOpenModal()}
          className="rounded-pill"
        >
          <iconify-icon
            icon="solar:add-circle-bold"
            className="me-2"
          />

          Nouveau Caissier
        </Button>
      </div>

      {/* MESSAGES */}

      {error && (
        <Alert
          variant="danger"
          onClose={() => setError('')}
          dismissible
        >
          {error}
        </Alert>
      )}

      {successMessage && (
        <Alert
          variant="success"
          onClose={() => setSuccessMessage('')}
          dismissible
        >
          {successMessage}
        </Alert>
      )}

      {/* LISTE DES CAISSIERS */}

      {cashiers.length === 0 && error ? null : cashiers.length === 0 ? (
        <Card className="border-0 shadow-sm">
          <Card.Body className="text-center py-5">

            <iconify-icon
              icon="solar:users-group-rounded-bold-duotone"
              style={{
                fontSize: '64px',
                opacity: 0.3
              }}
            />

            <p className="text-muted mt-3 mb-0">
              Aucun caissier créé pour le moment
            </p>

            <Button
              variant="primary"
              onClick={() => handleOpenModal()}
              className="mt-3 rounded-pill"
            >
              Créer votre premier caissier
            </Button>

          </Card.Body>
        </Card>
      ) : (
        <Card className="border-0 shadow-sm">
          <Card.Body className="p-0">

            <Table hover responsive className="align-middle mb-0">
              <thead className="bg-light">
                <tr>
                  <th className="ps-4">Nom</th>
                  <th>Email</th>
                  <th>Rôle</th>
                  <th>Statut</th>
                  <th>Date de création</th>
                </tr>
              </thead>

              <tbody>
                {cashiers.map((cashier) => (
                  <tr key={cashier._id}>

                    {/* NOM */}

                    <td className="ps-4">
                      <div className="d-flex align-items-center">

                        <div
                          className="bg-primary text-white rounded-circle d-flex align-items-center justify-content-center me-2"
                          style={{
                            width: '40px',
                            height: '40px'
                          }}
                        >
                          <iconify-icon
                            icon="solar:user-bold"
                            style={{
                              fontSize: '20px'
                            }}
                          />
                        </div>

                        <span className="fw-bold">
                          {cashier.nom}
                        </span>

                      </div>
                    </td>

                    {/* EMAIL */}

                    <td>{cashier.email}</td>

                    {/* RÔLE */}

                    <td>
                      <Badge bg="info">
                        Caissier
                      </Badge>
                    </td>

                    {/* STATUT */}

                    <td>
                      <Badge
                        bg={cashier.active ? 'success' : 'warning'}
                      >
                        {cashier.active ? 'Actif' : 'Inactif'}
                      </Badge>
                    </td>

                    {/* DATE DE CRÉATION CORRIGÉE */}

                    <td>
                      {formatCreationDate(cashier)}
                    </td>

                  </tr>
                ))}
              </tbody>
            </Table>

          </Card.Body>
        </Card>
      )}

      {/* MODALE CRÉATION / MODIFICATION */}

      <Modal
        show={showModal}
        onHide={() => !submitLoading && handleCloseModal()}
        centered
      >
        <Form onSubmit={handleSubmit}>

          <Modal.Header closeButton>
            <Modal.Title>
              <iconify-icon
                icon={
                  editMode
                    ? 'solar:pen-new-square-bold-duotone'
                    : 'solar:user-plus-bold-duotone'
                }
                className="me-2"
              />

              {editMode ? 'Modifier le Caissier' : 'Nouveau Caissier'}
            </Modal.Title>
          </Modal.Header>

          <Modal.Body>

            {error && <Alert variant="danger">{error}</Alert>}
            {!editMode && (
              <Alert variant="info" className="mb-3">
                <small>
                  <iconify-icon
                    icon="solar:info-circle-bold"
                    className="me-1"
                  />

                  Le caissier aura accès uniquement aux fonctionnalités
                  de vente, caisse et créances de votre boutique.
                </small>
              </Alert>
            )}

            {/* PRÉNOM */}

            <Form.Group className="mb-3">
              <Form.Label>Prénom <span className="text-danger">*</span></Form.Label>
              <Form.Control
                type="text"
                value={formData.prenom}
                onChange={(e) => setFormData({ ...formData, prenom: e.target.value })}
                required
                maxLength={50}
                placeholder="Ex: Jean"
              />
            </Form.Group>

            {/* NOM */}

            <Form.Group className="mb-3">
              <Form.Label>
                Nom <span className="text-danger">*</span>
              </Form.Label>

              <Form.Control
                type="text"
                value={formData.nom}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    nom: e.target.value
                  })
                }
                required
                maxLength={50}
                placeholder="Ex: Dupont"
              />
            </Form.Group>

            {/* EMAIL */}

            <Form.Group className="mb-3">
              <Form.Label>
                Email <span className="text-danger">*</span>
              </Form.Label>

              <Form.Control
                type="email"
                value={formData.email}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    email: e.target.value
                  })
                }
                required
                placeholder="Ex: caissier@boutique.com"
              />
            </Form.Group>

            {/* MOT DE PASSE */}

            <Form.Group className="mb-3">
              <Form.Label>
                Mot de passe {!editMode && (
                  <span className="text-danger">*</span>
                )}

                {editMode && (
                  <span className="text-muted fw-normal">
                    {' '}(optionnel — laissez vide pour garder l'actuel)
                  </span>
                )}
              </Form.Label>

              <Form.Control
                type="password"
                value={formData.password}
                onChange={(e) =>
                  setFormData({
                    ...formData,
                    password: e.target.value
                  })
                }
                minLength={8}
                required={!editMode}
                placeholder={
                  editMode
                    ? 'Nouveau mot de passe (optionnel)'
                    : 'Mot de passe'
                }
              />

              {!editMode && (
                <Form.Text className="text-muted">
                  Au moins 8 caractères, maximum 72 octets.
                </Form.Text>
              )}
            </Form.Group>

          </Modal.Body>

          <Modal.Footer>

            <Button
              variant="secondary"
              onClick={handleCloseModal}
              disabled={submitLoading}
            >
              Annuler
            </Button>

            <Button
              variant="primary"
              type="submit"
              disabled={submitLoading}
            >
              {submitLoading ? (
                <>
                  <Spinner
                    as="span"
                    animation="border"
                    size="sm"
                    className="me-2"
                  />

                  {editMode ? 'Enregistrement...' : 'Création...'}
                </>
              ) : (
                <>
                  <iconify-icon
                    icon="solar:check-circle-bold"
                    className="me-2"
                  />

                  {editMode ? 'Enregistrer' : 'Créer le compte'}
                </>
              )}
            </Button>

          </Modal.Footer>
        </Form>
      </Modal>

    </div>
  );
};

export default CashiersView;
