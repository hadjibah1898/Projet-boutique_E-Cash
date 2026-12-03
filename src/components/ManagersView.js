import React, { useState, useEffect, useCallback, useRef } from 'react';
import { Button, Form, Modal, Alert, Spinner, Badge, OverlayTrigger, Tooltip, Card, Pagination } from 'react-bootstrap';
import TableComponent from './common/Table';
import { authAPI, boutiqueAPI, venteAPI } from '../services/api';
import { toast } from 'react-toastify';

const ManagersView = () => {
  const [managers, setManagers] = useState([]);
  const [boutiques, setBoutiques] = useState([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');
  const [successMessage, setSuccessMessage] = useState('');
  const [searchTerm, setSearchTerm] = useState('');
  const [filterBoutique, setFilterBoutique] = useState('');
  const [filterStatus, setFilterStatus] = useState('');
  const [statusManager, setStatusManager] = useState(null);
  const [statusLoading, setStatusLoading] = useState(false);
  const [statusError, setStatusError] = useState('');
  const statusLock = useRef(false);
  
  const [currentPage, setCurrentPage] = useState(1);
  const [totalPages, setTotalPages] = useState(1);
  const itemsPerPage = 10;

  const [showModal, setShowModal] = useState(false);
  const [editMode, setEditMode] = useState(false);
  const [currentManagerId, setCurrentManagerId] = useState(null);
  const [formData, setFormData] = useState({ nom: '', prenom: '', email: '', password: '', storeId: '' });

  const [showHistoryModal, setShowHistoryModal] = useState(false);
  const [managerHistory, setManagerHistory] = useState([]);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [selectedManager, setSelectedManager] = useState(null);
  const [historyPage, setHistoryPage] = useState(1);
  const [historyTotalPages, setHistoryTotalPages] = useState(1);

  const fetchData = useCallback(async () => {
    try {
      setLoading(true);
      setError('');
      
      
      
      const [managersRes, boutiquesRes] = await Promise.all([
        authAPI.getUsers(),
        boutiqueAPI.getAll()
      ]);

      let managersList = [];
      if (Array.isArray(managersRes)) managersList = managersRes;
      else if (Array.isArray(managersRes?.data)) managersList = managersRes.data;
      else if (Array.isArray(managersRes?.data?.data)) managersList = managersRes.data.data;

      let boutiquesList = [];
      if (Array.isArray(boutiquesRes)) boutiquesList = boutiquesRes;
      else if (Array.isArray(boutiquesRes?.data)) boutiquesList = boutiquesRes.data;
      else if (Array.isArray(boutiquesRes?.data?.data)) boutiquesList = boutiquesRes.data.data;

      const stores = boutiquesList.map(b => ({
        ...b,
        storeId: b.storeId ?? b._id ?? b.boutiqueId,
        nom: b.nom ?? b.vcStoreName ?? b.vcNomBoutique,
        active: [true, 1, '1', 'true'].includes(b.active ?? b.btEnabled ?? b.btActif)
      })).filter(b => Number.isSafeInteger(Number(b.storeId)) && Number(b.storeId) > 0);

      const normalizedManagers = managersList.filter(m =>
        ['MANAGER', 'GÉRANT', 'GERANT'].includes(String(m.roleCode ?? m.role ?? '').toUpperCase())
      ).map(m => {
        const id = m.userId ?? m._id;
        const assignedStores = stores.filter(b => Array.isArray(b.vendeurs) && b.vendeurs.some(v =>
          String(typeof v === 'object' && v !== null ? (v.userId ?? v._id ?? v.utilisateurId) : v) === String(id)
        ));
        const bId = m.storeId ?? m.boutiqueId ?? m.boutique?._id ??
          (assignedStores.length === 1 ? assignedStores[0].storeId : null);
        const found = stores.find(b => String(b.storeId) === String(bId));
        return {
          ...m,
          _id: id,
          active: [true, 1, '1', 'true'].includes(m.active ?? m.btIsActive ?? m.btActif)
            ? true : [false, 0, '0', 'false'].includes(m.active ?? m.btIsActive ?? m.btActif) ? false : null,
          email: m.email ?? m.vcEmail ?? '',
          boutiqueNom: m.vcStoreName ?? m.boutique?.nom ?? found?.nom ?? m.boutiqueNom ?? 'Non renseignée',
          storeId: bId ?? ''
        };
      });
      const term = searchTerm.trim().toLowerCase();
      const filtered = normalizedManagers.filter(m =>
        (!filterBoutique || String(m.storeId) === String(filterBoutique)) &&
        (!filterStatus || m.active === (filterStatus === 'active')) &&
        [m.nom, m.email, m.telephone, m.boutiqueNom].some(v => String(v ?? '').toLowerCase().includes(term))
      );
      const pages = Math.max(1, Math.ceil(filtered.length / itemsPerPage));
      const page = Math.min(currentPage, pages);
      setManagers(filtered.slice((page - 1) * itemsPerPage, page * itemsPerPage));
      setTotalPages(pages);
      if (page !== currentPage) setCurrentPage(page);
      setBoutiques(stores);      
    } catch (err) {
      console.error("Erreur complète :", err);
      setError(err.response?.data?.message || 'Erreur lors du chargement des données.');
      toast.error("Impossible de charger les données.");
    } finally {
      setLoading(false);
    }
  }, [currentPage, searchTerm, filterBoutique, filterStatus]);

  useEffect(() => {
    fetchData();
  }, [fetchData]);

  const handleOpenModal = (manager = null) => {
    if (manager) {
      setEditMode(true);
      setCurrentManagerId(manager._id);
      const fullName = manager.nom || '';
      const nameParts = fullName.trim().split(/\s+/);
      const prenom = nameParts[0] || '';
      const nom = nameParts.slice(1).join(' ') || '';
      
      setFormData({ 
        nom: nom, 
        prenom: prenom, 
        email: manager.email || manager.vcEmail || '', 
        password: '', 
        storeId: String(manager.storeId || '') // Le storeId est maintenant garanti
      });
    } else {
      setEditMode(false);
      setFormData({ nom: '', prenom: '', email: '', password: '', storeId: boutiques.some(b => String(b.storeId) === String(filterBoutique) && b.active) ? filterBoutique : '' });
    }
    setShowModal(true);
  };

  const isActiveStore = (b) => {
    const status = b.active ?? b.btEnabled ?? b.btActif;
    return status === true || status === 1;
  };

  const handleSubmit = async (e) => {
    e.preventDefault();
    setError('');
    if (!editMode && !boutiques.some(b => String(b.storeId) === String(formData.storeId) && isActiveStore(b))) return toast.error("Veuillez sélectionner une boutique active.");

    try {
      if (editMode) {
        const updatePayload = { nom: `${formData.prenom} ${formData.nom}`.trim(), email: formData.email, ...(formData.password ? { password: formData.password } : {}) };
        await authAPI.updateManager(currentManagerId, updatePayload);
        setSuccessMessage('Le profil du gérant a été mis à jour avec succès !');
      } else {
        const managerPayload = { nom: formData.nom, prenom: formData.prenom, email: formData.email, password: formData.password, storeId: parseInt(formData.storeId, 10) };
        await authAPI.createManager(managerPayload);
        setSuccessMessage('Nouveau gérant créé avec succès !');
      }
      setShowModal(false);
      fetchData();
      setTimeout(() => setSuccessMessage(''), 3000);
    } catch (err) {
      const msg = err.response?.data?.message || "Une erreur est survenue lors de l'enregistrement.";
      setError(msg);
      toast.error(msg);
    }
  };

  const openStatusModal = (manager) => {
    if (typeof manager.active !== 'boolean') return;
    setStatusError('');
    setStatusManager(manager);
  };

  const closeStatusModal = () => {
    if (statusLock.current) return;
    setStatusManager(null);
    setStatusError('');
  };

  const confirmStatus = async () => {
    if (!statusManager || statusLock.current || typeof statusManager.active !== 'boolean') return;
    const id = Number(statusManager._id);
    if (!Number.isSafeInteger(id) || id <= 0 || id > 2147483647) {
      setStatusError('Identifiant du gérant invalide.');
      return;
    }
    const target = !statusManager.active;
    statusLock.current = true;
    setStatusLoading(true);
    setStatusError('');
    setSuccessMessage('');
    try {
      if (target) await authAPI.restoreManager(id);
      else await authAPI.deleteManager(id);
      setStatusManager(null);
      setSuccessMessage(target ? 'Gérant réactivé avec succès.' : 'Gérant désactivé avec succès.');
      await fetchData();
    } catch (err) {
      setStatusError(err.response?.data?.message || err.message || 'Impossible de modifier le statut.');
    } finally {
      statusLock.current = false;
      setStatusLoading(false);
    }
  };

  const loadHistory = async (manager, page = 1) => {
    setHistoryLoading(true);
    setHistoryPage(page);
    if (manager) setSelectedManager(manager);
    const mId = manager ? manager._id : selectedManager?._id;
    try {
      const res = await venteAPI.getHistorique({ gerantId: mId, page, limit: 10 });
      const allSales = (res.data && res.data.ventes) ? res.data.ventes : (res.ventes || res.data || []);
      setManagerHistory(allSales);
      setHistoryTotalPages((res.data && res.data.totalPages) ? res.data.totalPages : (res.totalPages || 1));
      setShowHistoryModal(true);
    } catch (err) {
      setError("Impossible de charger l'historique.");
    } finally {
      setHistoryLoading(false);
    }
  };

  const columns = [
    { 
      key: 'nom', 
      label: 'Nom / Email',
      render: (nom, manager) => (
        <div>
          <div className="fw-bold">{nom}</div>
          <div className="text-muted small">{manager.email}</div>
        </div>
      )
    },
    { 
      key: 'boutiqueNom', // ✅ Utilisation de la propriété croisée
      label: 'Boutique', 
      render: (nomBoutique) => <span className="fw-medium">{nomBoutique}</span>
    },
    { 
      key: 'active', 
      label: 'Statut', 
      render: (a) => <Badge bg={a === true ? 'success' : a === false ? 'danger' : 'secondary'}>{a === true ? 'Actif' : a === false ? 'Inactif' : 'Inconnu'}</Badge> 
    },
    {
      key: 'actions',
      label: 'Actions',
      render: (_, manager) => (
        <div className="d-flex gap-2">
          <OverlayTrigger overlay={<Tooltip>Ventes</Tooltip>}>
            <Button variant="link" className="text-info p-0" onClick={() => loadHistory(manager, 1)}>
              <iconify-icon icon="solar:bill-list-bold" style={{ fontSize: '20px' }}></iconify-icon>
            </Button>
          </OverlayTrigger>
          <OverlayTrigger overlay={<Tooltip>Modifier</Tooltip>}>
            <Button variant="link" className="text-primary p-0" onClick={() => handleOpenModal(manager)}>
              <iconify-icon icon="solar:pen-new-square-linear" style={{ fontSize: '20px' }}></iconify-icon>
            </Button>
          </OverlayTrigger>
          {typeof manager.active === 'boolean' && (
            <OverlayTrigger overlay={<Tooltip>{manager.active ? 'Désactiver' : 'Réactiver'}</Tooltip>}>
              <Button variant="link" className={`p-0 ${manager.active ? 'text-danger' : 'text-success'}`}
                aria-label={manager.active ? 'Désactiver le gérant' : 'Réactiver le gérant'}
                disabled={statusLoading} onClick={() => openStatusModal(manager)}>
                <iconify-icon icon={manager.active ? 'solar:pause-circle-bold' : 'solar:play-circle-bold'} className="fs-5" />
              </Button>
            </OverlayTrigger>
          )}
        </div>
      )
    }
  ];

  if (loading) return <div className="text-center p-5"><Spinner animation="border" variant="primary" /></div>;

  return (
    <div className="p-4">
      <div className="d-flex justify-content-between align-items-center mb-4">
        <h3 className="fw-bold">Gestion des Gérants</h3>
        <Button variant="primary" onClick={() => handleOpenModal()} className="rounded-pill px-4">
          Ajouter un Gérant
        </Button>
      </div>

      <div className="d-flex gap-3 mb-4 align-items-center">
        <Form.Control className="w-25 shadow-sm" placeholder="Rechercher..." value={searchTerm} onChange={(e) => { setSearchTerm(e.target.value); setCurrentPage(1); }} />
        <Form.Select className="w-25 shadow-sm" value={filterBoutique} onChange={(e) => { setFilterBoutique(e.target.value); setCurrentPage(1); }}>
          <option value="">Toutes les boutiques</option>
          {boutiques.map(b => <option key={b.storeId} value={b.storeId}>{b.nom || b.vcStoreName}</option>)}
        </Form.Select>
        <Form.Select className="w-25 shadow-sm" aria-label="Filtrer par statut" value={filterStatus} onChange={e => { setFilterStatus(e.target.value); setCurrentPage(1); }}>
          <option value="">Tous les statuts</option>
          <option value="active">Actifs</option>
          <option value="inactive">Inactifs</option>
        </Form.Select>
      </div>

      {successMessage && <Alert variant="success" dismissible onClose={() => setSuccessMessage('')}>{successMessage}</Alert>}
      {error && <Alert variant="danger" dismissible onClose={() => setError('')}>{error}</Alert>}

      <Card className="border-0 shadow-sm rounded-4 overflow-hidden">
        <TableComponent columns={columns} data={managers} emptyMessage="Aucun gérant." />
        
        {totalPages > 1 && (
          <div className="d-flex justify-content-center p-3 border-top">
            <Pagination className="mb-0">
              <Pagination.Prev onClick={() => setCurrentPage(prev => Math.max(prev - 1, 1))} disabled={currentPage === 1} />
              <Pagination.Next onClick={() => setCurrentPage(prev => Math.min(prev + 1, totalPages))} disabled={currentPage === totalPages} />
            </Pagination>
          </div>
        )}
      </Card>

      <Modal show={showModal} onHide={() => setShowModal(false)}>
        <Modal.Header closeButton><Modal.Title>{editMode ? 'Modifier' : 'Ajouter'} un gérant</Modal.Title></Modal.Header>
        <Form onSubmit={handleSubmit}>
          <Modal.Body>
            <Form.Group className="mb-3">
              <Form.Label>Prénom</Form.Label>
              <Form.Control value={formData.prenom} onChange={e => setFormData({...formData, prenom: e.target.value})} required />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Nom</Form.Label>
              <Form.Control value={formData.nom} onChange={e => setFormData({...formData, nom: e.target.value})} required />
            </Form.Group>
            <Form.Group className="mb-3">
              <Form.Label>Email</Form.Label>
              <Form.Control type="email" value={formData.email} onChange={e => setFormData({...formData, email: e.target.value})} required />
            </Form.Group>
            {!editMode && (
              <Form.Group className="mb-3">
                <Form.Label>Mot de passe</Form.Label>
                <Form.Control type="password" value={formData.password} onChange={e => setFormData({...formData, password: e.target.value})} required />
              </Form.Group>
            )}
            <Form.Group>
              <Form.Label>Boutique</Form.Label>
              <Form.Select disabled={editMode} value={formData.storeId} onChange={e => setFormData({...formData, storeId: e.target.value})} required>
                <option value="">{boutiques.some(isActiveStore) ? 'Sélectionner une boutique' : 'Aucune boutique active disponible'}</option>
                {boutiques.filter(b => editMode || isActiveStore(b)).map(b => <option key={b.storeId} value={b.storeId}>{b.nom || b.vcStoreName}{['Centrale', 'MAGASIN_PRINCIPAL'].includes(b.type) ? ' (Dépôt principal)' : ''}</option>)}
              </Form.Select>
              {editMode && <Form.Text>La modification du profil ne change pas l'affectation.</Form.Text>}
              {!editMode && !boutiques.some(isActiveStore) && <Alert variant="warning" className="mt-2 mb-0">Aucune boutique active retournée par le serveur.</Alert>}
            </Form.Group>
          </Modal.Body>
          <Modal.Footer>
            <Button variant="secondary" onClick={() => setShowModal(false)}>Annuler</Button>
            <Button variant="primary" type="submit">Enregistrer</Button>
          </Modal.Footer>
        </Form>
      </Modal>

      <Modal show={statusManager !== null} onHide={closeStatusModal} centered backdrop={statusLoading ? 'static' : true} keyboard={!statusLoading}>
        <Modal.Header closeButton={!statusLoading}>
          <Modal.Title>{statusManager?.active ? 'Désactiver le gérant' : 'Réactiver le gérant'}</Modal.Title>
        </Modal.Header>
        <Modal.Body>
          {statusError && <Alert variant="danger">{statusError}</Alert>}
          <Alert variant={statusManager?.active ? 'warning' : 'success'} className="mb-0">
            Voulez-vous vraiment {statusManager?.active ? 'désactiver' : 'réactiver'} le compte de <strong>{statusManager?.nom}</strong> ?
            <p className="mb-0 mt-2">{statusManager?.active ? 'Cette action demande la désactivation du compte, sans suppression de ses données.' : 'Cette action demande la réactivation du compte.'}</p>
          </Alert>
        </Modal.Body>
        <Modal.Footer>
          <Button variant="secondary" disabled={statusLoading} onClick={closeStatusModal}>Annuler</Button>
          <Button variant={statusManager?.active ? 'danger' : 'success'} disabled={statusLoading || !statusManager} onClick={confirmStatus}>
            {statusLoading ? <><Spinner animation="border" size="sm" className="me-2" />Traitement...</> : statusManager?.active ? 'Désactiver' : 'Réactiver'}
          </Button>
        </Modal.Footer>
      </Modal>

      <Modal show={showHistoryModal} onHide={() => setShowHistoryModal(false)} size="lg">
        <Modal.Header closeButton><Modal.Title>Historique de {selectedManager?.nom}</Modal.Title></Modal.Header>
        <Modal.Body>
          {historyLoading ? <div className="text-center p-4"><Spinner animation="border" /></div> : (
            <>
              <TableComponent 
                columns={[
                  { key: 'createdAt', label: 'Date', render: d => new Date(d).toLocaleDateString() },
                  { key: 'article', label: 'Article', render: a => a?.nom || 'N/A' },
                  { key: 'prixTotal', label: 'Total', render: p => p.toLocaleString() + ' GNF' }
                ]} 
                data={managerHistory} 
              />
              {historyTotalPages > 1 && (
                <Pagination className="justify-content-center mt-3">
                  {[...Array(historyTotalPages)].map((_, i) => (
                    <Pagination.Item key={i+1} active={i+1 === historyPage} onClick={() => loadHistory(null, i+1)}>
                      {i+1}
                    </Pagination.Item>
                  ))}
                </Pagination>
              )}
            </>
          )}
        </Modal.Body>
      </Modal>
    </div>
  );
};

export default ManagersView;