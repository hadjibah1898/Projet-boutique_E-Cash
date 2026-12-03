// src/components/ShopsView.js

import React, { useState, useEffect } from 'react';
import {
  Button,
  Form,
  Modal,
  Alert,
  Spinner,
  Badge,
  Card,
  Pagination
} from 'react-bootstrap';

import TableComponent from './common/Table';
import ErrorBoundary from './common/ErrorBoundary';
import { boutiqueAPI } from '../services/api';

// Vérifie correctement les différents formats du statut SQL/API.
const isBoutiqueActive = (value) => {
  return (
    value === true ||
    value === 1 ||
    value === '1' ||
    value === 'true'
  );
};

const ShopsView = () => {
  const [boutiques, setBoutiques] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');

  const [showModal, setShowModal] = useState(false);
  const [editMode, setEditMode] = useState(false);

  const [currentBoutique, setCurrentBoutique] = useState({
    _id: '', code: '', nom: '', adresse: '', type: 'Secondaire'
  });
  const [saving, setSaving] = useState(false);
  const [formError, setFormError] = useState('');

  const [currentPage, setCurrentPage] = useState(1);
  const itemsPerPage = 5;

  const [searchTerm, setSearchTerm] = useState('');
  // Modale de changement de statut.
  const [showStatusModal, setShowStatusModal] = useState(false);
  const [boutiqueToToggle, setBoutiqueToToggle] = useState(null);

  useEffect(() => {
    fetchBoutiques();
  }, []);

  // Récupération des boutiques.
  const fetchBoutiques = async () => {
    try {
      setLoading(true);

      const response = await boutiqueAPI.getAll();
      const rows = [response, response?.data, response?.data?.data].find(Array.isArray);
      if (!rows) throw new Error('Format de liste invalide.');
      setBoutiques(rows);
      setCurrentPage(prev => Math.min(prev, Math.max(1, Math.ceil(rows.length / itemsPerPage))));
    } catch (err) {
      setError(
        err.response?.data?.message || 'Erreur de chargement'
      );
    } finally {
      setLoading(false);
    }
  };

  const handleShowModal = (boutique = null) => {
    setFormError('');
    setEditMode(Boolean(boutique));
    setCurrentBoutique({
      _id: boutique?._id ?? boutique?.storeId ?? '',
      code: boutique?.code ?? boutique?.vcStoreCode ?? '',
      nom: boutique?.nom ?? '',
      adresse: boutique?.adresse ?? '',
      type: boutique?.type ?? 'Secondaire'
    });
    setShowModal(true);
  };

  const handleCloseModal = () => {
    if (!saving) setShowModal(false);
  };

  const handleChange = (e) => {
    const { name, value } = e.target;
    setCurrentBoutique(prev => ({ ...prev, [name]: value }));
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    if (saving) return;
    setFormError('');
    setError('');
    setSuccessMessage('');
    const nom = currentBoutique.nom.trim();
    const code = currentBoutique.code.trim().toUpperCase();
    const adresse = currentBoutique.adresse.trim();
    const type = currentBoutique.type;
    if (!nom || nom.length > 60) return setFormError('Nom obligatoire (60 caractères maximum).');
    if (adresse.length > 150) return setFormError('Adresse : 150 caractères maximum.');
    if (!editMode) {
      if (!code || code.length > 20) return setFormError('Code obligatoire (20 caractères maximum).');
      if (!['Centrale', 'Secondaire'].includes(type)) return setFormError('Type de boutique invalide.');
      if (type === 'Centrale' && boutiques.some(b => b.type === 'Centrale' && isBoutiqueActive(b.active))) {
        return setFormError('Une boutique principale active existe déjà.');
      }
    }
    setSaving(true);
    try {
      if (editMode) {
        await boutiqueAPI.update(currentBoutique._id, { nom, adresse });
      } else {
        await boutiqueAPI.create({ nom, code, adresse, type });
      }
      setShowModal(false);
      setSuccessMessage(editMode ? 'Boutique modifiée avec succès !' : 'Boutique créée avec succès !');
      await fetchBoutiques();
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {
      setFormError(err.response?.data?.message || err.response?.data?.error || err.message || "Erreur d'enregistrement");
    } finally {
      setSaving(false);
    }
  };

  /**
   * DÉSACTIVATION / RÉACTIVATION LOGIQUE
   *
   * Aucun DELETE n'est exécuté.
   * On modifie uniquement le statut de la boutique.
   */
  const executeToggleStatus = async () => {
    if (!boutiqueToToggle) return;

    try {
      const isCurrentlyActive = isBoutiqueActive(
        boutiqueToToggle.active
      );

      if (isCurrentlyActive) {
        await boutiqueAPI.deactivate(boutiqueToToggle._id);

        setSuccessMessage(
          'Boutique désactivée avec succès. Toutes ses données sont conservées.'
        );
      } else {
        await boutiqueAPI.activate(boutiqueToToggle._id);

        setSuccessMessage(
          'Boutique réactivée avec succès.'
        );
      }

      await fetchBoutiques();

      setShowStatusModal(false);
      setBoutiqueToToggle(null);

      setTimeout(() => setSuccessMessage(''), 4000);
    } catch (err) {
      setError(
        err.response?.data?.message ||
        err.response?.data?.error ||
        'Erreur lors du changement de statut de la boutique.'
      );

      setShowStatusModal(false);
    }
  };

  // Colonnes du tableau.
  const columns = [
    {
      key: 'nom',
      label: 'Nom',

      render: (nom, boutique) => (
        <div className="d-flex align-items-center flex-wrap gap-2">
          <div className="d-flex align-items-center">
            <iconify-icon
              icon={
                boutique.type === 'Centrale'
                  ? 'solar:home-2-bold'
                  : 'solar:shop-2-linear'
              }
              className={`me-2 fs-5 ${
                boutique.type === 'Centrale'
                  ? 'text-primary'
                  : 'text-muted'
              }`}
            ></iconify-icon>

            <span
              className={
                boutique.type === 'Centrale'
                  ? 'fw-bold text-primary'
                  : ''
              }
            >
              {nom}
            </span>

            {(boutique.code || boutique.vcStoreCode) && (
              <Badge
                bg="light"
                text="dark"
                className="border ms-2 fw-normal"
                style={{ fontSize: '0.7rem' }}
              >
                {boutique.code || boutique.vcStoreCode}
              </Badge>
            )}
          </div>
        </div>
      )
    },

    {
      key: 'adresse',
      label: 'Adresse'
    },

    {
      key: 'type',
      label: 'Type',

      render: (value) => (
        <Badge
          pill
          bg={value === 'Centrale' ? 'primary' : 'secondary'}
        >
          {
            value === 'Centrale'
              ? 'Dépôt Principal'
              : (value || 'Secondaire')
          }
        </Badge>
      )
    },

    {
      key: 'active',
      label: 'Statut',

      render: (value) => {
        const active = isBoutiqueActive(value);

        return (
          <Badge
            pill
            bg={active ? 'success' : 'danger'}
          >
            {active ? 'Active' : 'Inactive'}
          </Badge>
        );
      }
    },

    {
      key: 'vendeurs',
      label: 'Gérants Assignés',

      render: (vendeurs, boutique) => {
        if (boutique.vendeursDisponibles === false) return <span className="text-muted small">Indisponible</span>;
        const displayList = Array.isArray(vendeurs) ? vendeurs : [];

        return (
          <div className="d-flex flex-wrap gap-1">
            {displayList.length > 0 ? (
              displayList.map((v, i) => (
                <Badge
                  key={i}
                  bg="light"
                  text="dark"
                  className="border fw-normal"
                >
                  <iconify-icon
                    icon="solar:user-bold"
                    className="me-1 small"
                  ></iconify-icon>

                  {typeof v === 'object'
                    ? (v.nom || 'Gérant')
                    : 'Gérant'}
                </Badge>
              ))
            ) : (
              <span className="text-muted small italic">
                Aucun
              </span>
            )}
          </div>
        );
      }
    },

    {
      key: 'actions',
      label: 'Actions',

      render: (_, boutique) => {
        const active = isBoutiqueActive(boutique.active);

        return (
          <div className="d-flex gap-2">
            {/* Modifier */}
            <Button
              variant="link"
              className="text-primary p-0"
              title="Modifier la boutique"
              onClick={() => handleShowModal(boutique)}
            >
              <iconify-icon
                icon="solar:pen-new-square-linear"
                style={{ fontSize: '20px' }}
              ></iconify-icon>
            </Button>

            {/* Désactiver ou réactiver */}
            <Button
              variant="link"
              className={`${
                active ? 'text-warning' : 'text-success'
              } p-0`}
              title={
                active
                  ? 'Désactiver la boutique'
                  : 'Réactiver la boutique'
              }
              onClick={() => {
                setBoutiqueToToggle(boutique);
                setShowStatusModal(true);
              }}
            >
              <iconify-icon
                icon={
                  active
                    ? 'solar:power-bold'
                    : 'solar:restart-bold'
                }
                style={{ fontSize: '20px' }}
              />
            </Button>
          </div>
        );
      }
    }
  ];

  const filteredBoutiques = (boutiques || []).filter(
    b =>
      (b.nom || '')
        .toLowerCase()
        .includes(searchTerm.toLowerCase())
  );

  const currentBoutiques = filteredBoutiques.slice(
    (currentPage - 1) * itemsPerPage,
    currentPage * itemsPerPage
  );

  const totalPages = Math.ceil(
    filteredBoutiques.length / itemsPerPage
  );

  if (loading) {
    return <Spinner animation="border" />;
  }

  return (
    <ErrorBoundary>
      <div className="p-4">

        {/* EN-TÊTE */}
        <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center mb-4 gap-3">
          <h3 className="fw-bold mb-0 text-body">
            Gestion des Boutiques
          </h3>

          <Button
            variant="primary"
            onClick={() => handleShowModal()}
            className="rounded-pill px-4 shadow-sm"
          >
            Ajouter une Boutique
          </Button>
        </div>

        {/* RECHERCHE */}
        <div className="mb-4">
          <Form.Control
            type="text"
            placeholder="Rechercher..."
            value={searchTerm}
            onChange={(e) => {
              setSearchTerm(e.target.value);
              setCurrentPage(1);
            }}
            style={{ maxWidth: '300px' }}
            className="shadow-sm"
          />
        </div>

        {/* MESSAGES */}
        {successMessage && (
          <Alert variant="success">
            {successMessage}
          </Alert>
        )}

        {error && (
          <Alert
            variant="danger"
            onClose={() => setError('')}
            dismissible
          >
            {error}
          </Alert>
        )}

        {/* TABLEAU DES BOUTIQUES */}
        <Card className="border-0 shadow-sm rounded-4 overflow-hidden">
          <Card.Body className="p-0">
            <TableComponent
              columns={columns}
              data={currentBoutiques}
              emptyMessage="Aucune boutique trouvée"
            />

            {totalPages > 1 && (
              <div className="d-flex justify-content-center p-3 border-top">
                <Pagination className="mb-0">
                  <Pagination.Prev
                    onClick={() =>
                      setCurrentPage(prev =>
                        Math.max(prev - 1, 1)
                      )
                    }
                    disabled={currentPage === 1}
                  />

                  <Pagination.Next
                    onClick={() =>
                      setCurrentPage(prev =>
                        Math.min(prev + 1, totalPages)
                      )
                    }
                    disabled={currentPage === totalPages}
                  />
                </Pagination>
              </div>
            )}
          </Card.Body>
        </Card>

        {/* MODALE CRÉATION / MODIFICATION */}
        <Modal
          show={showModal}
          onHide={handleCloseModal}
        >
          <Modal.Header closeButton>
            <Modal.Title>
              {editMode ? 'Modifier' : 'Nouvelle'} Boutique
            </Modal.Title>
          </Modal.Header>

          <Form onSubmit={handleSubmit}>
            <Modal.Body>
              {formError && <Alert variant="danger">{formError}</Alert>}

              <Form.Group className="mb-3">
                <Form.Label>Nom <span className="text-danger">*</span></Form.Label>

                <Form.Control
                  type="text"
                  name="nom"
                  value={currentBoutique.nom}
                  onChange={handleChange}
                  maxLength={60}
                  required
                />
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>
                  Code <span className="text-danger">*</span>
                </Form.Label>

                <Form.Control
                  type="text"
                  name="code"
                  value={currentBoutique.code || ''}
                  onChange={handleChange}
                  required
                  maxLength={20}
                  readOnly={editMode}
                />
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Adresse</Form.Label>

                <Form.Control
                  as="textarea"
                  name="adresse"
                  value={currentBoutique.adresse}
                  onChange={handleChange}
                  maxLength={150}
                />
              </Form.Group>

              <Form.Group className="mb-3">
                <Form.Label>Type</Form.Label>

                <Form.Select
                  name="type"
                  value={currentBoutique.type}
                  disabled={editMode}
                  onChange={handleChange}
                  required
                >
                  <option value="Secondaire">
                    Secondaire
                  </option>

                  <option value="Centrale">
                    Dépôt Principal
                  </option>
                </Form.Select>
              </Form.Group>

            </Modal.Body>

            <Modal.Footer>
              <Button
                variant="secondary"
                onClick={handleCloseModal}
              >
                Annuler
              </Button>

              <Button
                variant="primary"
                type="submit"
                disabled={saving}
              >
                {saving ? <Spinner animation="border" size="sm" /> : (editMode ? 'Modifier' : 'Créer')}
              </Button>
            </Modal.Footer>
          </Form>
        </Modal>

        {/* MODALE DÉSACTIVATION / RÉACTIVATION */}
        <Modal
          show={showStatusModal}
          onHide={() => setShowStatusModal(false)}
          centered
        >
          <Modal.Header closeButton>
            <Modal.Title
              className={
                isBoutiqueActive(boutiqueToToggle?.active)
                  ? 'text-warning'
                  : 'text-success'
              }
            >
              {
                isBoutiqueActive(boutiqueToToggle?.active)
                  ? 'Désactiver la boutique ?'
                  : 'Réactiver la boutique ?'
              }
            </Modal.Title>
          </Modal.Header>

          <Modal.Body>
            {
              isBoutiqueActive(boutiqueToToggle?.active)
                ? 'Voulez-vous désactiver cette boutique ?'
                : 'Voulez-vous réactiver cette boutique ?'
            }

            {isBoutiqueActive(boutiqueToToggle?.active) && (
              <Alert
                variant="info"
                className="mt-3 mb-0"
              >
                <strong>Important :</strong> cette opération ne supprime
                aucune donnée.

                Les produits, les stocks, les ventes et les historiques
                seront conservés.

                La boutique pourra être réactivée ultérieurement.
              </Alert>
            )}
          </Modal.Body>

          <Modal.Footer>
            <Button
              variant="secondary"
              onClick={() => setShowStatusModal(false)}
            >
              Annuler
            </Button>

            <Button
              variant={
                isBoutiqueActive(boutiqueToToggle?.active)
                  ? 'warning'
                  : 'success'
              }
              onClick={executeToggleStatus}
            >
              {
                isBoutiqueActive(boutiqueToToggle?.active)
                  ? 'Désactiver'
                  : 'Réactiver'
              }
            </Button>
          </Modal.Footer>
        </Modal>

      </div>
    </ErrorBoundary>
  );
};

export default ShopsView;