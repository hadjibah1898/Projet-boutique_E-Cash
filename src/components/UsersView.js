/**
 * @file UsersView.js
 * @description Vue de gestion des utilisateurs (SuperAdmin, Admin, AdminBar) : création, validation, suspension.
 */

import React, { useState, useEffect, useCallback } from 'react';
import { Card, Table, Button, Badge, Modal, Form, Spinner, InputGroup, OverlayTrigger, Tooltip, Tabs, Tab, Row, Col, Alert, Pagination } from 'react-bootstrap';
import { authAPI, boutiqueAPI, companyAPI } from '../services/api';
import { toast } from 'react-toastify';
import { useSearchParams } from 'react-router-dom';

// Vue de supervision : aucun appel de mutation.
const listOf = response => {
    const rows = [response, response?.data, response?.data?.data, response?.data?.users].find(Array.isArray);
    if (!rows) throw new Error('Format de réponse inattendu.');
    return rows;
};
const roleCodeOf = u => {
    const role = String(u.roleCode ?? u.role ?? '').trim().toUpperCase();
    return ({ SUPERADMIN: 'SUPER_ADMIN', 'GÉRANT': 'MANAGER', GERANT: 'MANAGER', CAISSIER: 'CASHIER' })[role] || role;
};
const statusOf = u => {
    const value = u.active ?? u.btIsActive ?? u.btActif;
    return value === true || value === 1 ? true : value === false || value === 0 ? false : null;
};
const displayDate = value => {
    const d = value ? new Date(value) : null;
    return d && !Number.isNaN(d.getTime()) ? d.toLocaleString('fr-FR') : '—';
};
const SuperAdminUsersView = () => {
    const [users, setUsers] = useState([]);
    const [companies, setCompanies] = useState([]);
    const [loading, setLoading] = useState(true);
    const [errors, setErrors] = useState([]);
    const [complete, setComplete] = useState(false);
    const [search, setSearch] = useState('');
    const [role, setRole] = useState('');
    const [company, setCompany] = useState('');
    const [store, setStore] = useState('');
    const [tab, setTab] = useState('all');
    const [page, setPage] = useState(1);
    const sequence = React.useRef(0);
    const load = useCallback(async () => {
        const request = ++sequence.current;
        setLoading(true);
        setErrors([]);
        setComplete(false);
        const results = await Promise.allSettled([
            Promise.resolve().then(() => authAPI.getUsers()).then(listOf),
            Promise.resolve().then(() => authAPI.getDeletedUsers()).then(listOf),
            Promise.resolve().then(() => companyAPI.getAll()).then(listOf)
        ]);
        if (request !== sequence.current) return;
        const merged = new Map();
        const messages = [];
        results.forEach((result, i) => {
            if (result.status === 'rejected') {
                messages.push(`${['Utilisateurs', 'Comptes désactivés', 'Entreprises'][i]} : ${result.reason?.response?.data?.message || result.reason?.message || 'Chargement impossible.'}`);
            }
        });
        for (let i = 0; i < 2; i++) {
            if (results[i].status !== 'fulfilled') continue;
            for (const u of results[i].value) {
                const id = u.userId ?? u._id ?? u.utilisateurId;
                if (id == null) { messages.push('Un compte sans identifiant a été ignoré.'); continue; }
                const key = String(id);
                const previous = merged.get(key) || {};
                merged.set(key, { ...previous, ...u, id: key, active: i === 1 ? false : statusOf(u) });
            }
        }
        setUsers([...merged.values()]);
        setCompanies(results[2].status === 'fulfilled' ? results[2].value : []);
        setComplete(results.slice(0, 2).every(r => r.status === 'fulfilled') && !messages.some(m => m.includes('sans identifiant')));
        setErrors(messages);
        setLoading(false);
    }, []);
    useEffect(() => {
        load();
        window.addEventListener('registrationProcessed', load);
        return () => { ++sequence.current; window.removeEventListener('registrationProcessed', load); };
    }, [load]);
    const companyName = u => companies.find(c => String(c.companyId ?? c.entrepriseId ?? c._id) === String(u.companyId))?.vcCompanyName || u.vcCompanyName || u.vcNomEntreprise || (u.companyId != null ? `Entreprise #${u.companyId}` : '—');
    const storeName = u => u.boutique?.nom || u.vcStoreName || u.vcNomBoutique || (u.storeId != null ? `Boutique #${u.storeId}` : '—');
    const nameOf = u => [u.vcFirstName ?? u.vcPrenom, u.vcLastName ?? u.vcNom].filter(Boolean).join(' ') || u.nom || '—';
    const companyOptions = [...new Map(users.filter(u => u.companyId != null).map(u => [String(u.companyId), companyName(u)])).entries()];
    const storeOptions = [...new Map(users.filter(u => u.storeId != null && (!company || String(u.companyId) === company)).map(u => [String(u.storeId), storeName(u)])).entries()];
    const active = users.filter(u => statusOf(u) === true).length;
    const inactive = users.filter(u => statusOf(u) === false).length;
    const filtered = users.filter(u => {
        const matches = [nameOf(u), u.email, u.vcEmail, u.telephone, u.vcPhoneNumber].some(v => String(v ?? '').toLowerCase().includes(search.trim().toLowerCase()));
        return matches && (!role || roleCodeOf(u) === role) && (!company || String(u.companyId) === company) && (!store || String(u.storeId) === store) && (tab === 'all' || statusOf(u) === (tab === 'active'));
    });
    useEffect(() => { setPage(1); }, [search, role, company, store, tab]);
    const pages = Math.max(1, Math.ceil(filtered.length / 10));
    const current = Math.min(page, pages);
    return (
        <div className="p-4 animate__animated animate__fadeIn">
            <div className="d-flex flex-wrap justify-content-between align-items-center gap-3 mb-4">
                <div><h3 className="fw-bold text-primary mb-0">Supervision des utilisateurs</h3><p className="text-muted mb-0">Consultation des comptes de la plateforme</p></div>
                <Button variant="outline-primary" disabled={loading} onClick={load}>Actualiser</Button>
            </div>
            {errors.length > 0 && <Alert variant="warning">{errors.map((e, i) => <div key={i}>{e}</div>)}{!complete && <div>Liste potentiellement incomplète.</div>}</Alert>}
            <Row className="g-3 mb-4">
                {[["Total utilisateurs", users.length, 'primary'], ['Comptes actifs', active, 'success'], ['Comptes désactivés', inactive, 'danger']].map(([label, count, color]) => <Col xs={12} md={4} key={label}><Card className="border-0 shadow-sm rounded-4 h-100"><Card.Body><div className="text-muted">{label}</div><h3 className={`fw-bold text-${color} mb-0`}>{complete ? count : '—'}</h3></Card.Body></Card></Col>)}
            </Row>
            <Card className="border-0 shadow-sm rounded-4 overflow-hidden">
                <Card.Header className="bg-body border-0 p-3">
                    <Row className="g-2">
                        <Col xs={12} lg={4}><Form.Control aria-label="Rechercher" placeholder="Nom, email ou téléphone" value={search} onChange={e => setSearch(e.target.value)} /></Col>
                        <Col xs={12} md={4} lg={2}><Form.Select aria-label="Rôle" value={role} onChange={e => setRole(e.target.value)}><option value="">Tous les rôles</option>{['SUPER_ADMIN','ADMIN','MANAGER','CASHIER'].map(r => <option key={r}>{r}</option>)}</Form.Select></Col>
                        <Col xs={12} md={4} lg={3}><Form.Select aria-label="Entreprise" value={company} onChange={e => {setCompany(e.target.value); setStore('');}}><option value="">Toutes les entreprises</option>{companyOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Form.Select></Col>
                        <Col xs={12} md={4} lg={3}><Form.Select aria-label="Boutique" value={store} onChange={e => setStore(e.target.value)}><option value="">Toutes les boutiques</option>{storeOptions.map(([id, name]) => <option key={id} value={id}>{name}</option>)}</Form.Select></Col>
                    </Row>
                </Card.Header>
                <Card.Body className="p-0">
                    <Tabs activeKey={tab} onSelect={k => k && setTab(k)} id="supervision-users-tabs" className="px-3 pt-3 mb-3">
                        <Tab eventKey="all" title="Tous les comptes" />
                        <Tab eventKey="active" title="Comptes actifs" />
                        <Tab eventKey="inactive" title="Comptes désactivés" />
                    </Tabs>
                    <Table responsive hover className="align-middle mb-0">
                        <thead className="small text-uppercase"><tr>{['Utilisateur','Rôle','Entreprise','Boutique','Création','Dernière connexion','Statut'].map(h => <th key={h}>{h}</th>)}</tr></thead>
                        <tbody>
                            {loading ? <tr><td colSpan={7} className="text-center py-5"><Spinner animation="border" /></td></tr> : filtered.length ? filtered.slice((current - 1) * 10, current * 10).map(u => <tr key={u.id}>
                                <td><div className="fw-bold">{nameOf(u)}</div><div className="small text-muted">{u.email ?? u.vcEmail ?? '—'}</div><div className="small text-muted">{u.telephone ?? u.vcPhoneNumber ?? '—'}</div></td>
                                <td><Badge bg="secondary">{roleCodeOf(u) || '—'}</Badge></td><td>{companyName(u)}</td><td>{storeName(u)}</td>
                                <td>{displayDate(u.createdAt ?? u.dtCreatedAt ?? u.dtCreation)}</td><td>{displayDate(u.dtLastLogin ?? u.dtDerniereConnexion ?? u.lastLogin)}</td>
                                <td><Badge bg={statusOf(u) === true ? 'success' : statusOf(u) === false ? 'danger' : 'secondary'}>{statusOf(u) === true ? 'Actif' : statusOf(u) === false ? 'Désactivé' : 'Inconnu'}</Badge></td>
                            </tr>) : <tr><td colSpan={7} className="text-center text-muted py-5">{complete ? 'Aucun utilisateur trouvé.' : 'Données indisponibles ou incomplètes.'}</td></tr>}
                        </tbody>
                    </Table>
                </Card.Body>
                <Card.Footer className="bg-body d-flex flex-wrap justify-content-between align-items-center gap-2"><small className="text-muted">{filtered.length} résultat(s) · Consultation uniquement</small><Pagination className="mb-0"><Pagination.Prev disabled={loading || current === 1} onClick={() => setPage(current - 1)} /><Pagination.Item active>{current} / {pages}</Pagination.Item><Pagination.Next disabled={loading || current === pages} onClick={() => setPage(current + 1)} /></Pagination></Card.Footer>
            </Card>
        </div>
    );
};

const LegacyUsersView = () => {
    const [searchParams, setSearchParams] = useSearchParams();
    const [users, setUsers] = useState([]);
    const [loading, setLoading] = useState(true);
    const [searchTerm, setSearchTerm] = useState('');
    const [activeTab, setActiveTab] = useState(searchParams.get('tab') || 'active');

    const [boutiques, setBoutiques] = useState([]);

    const [showModal, setShowModal] = useState(false);
    const [editMode, setEditMode] = useState(false);
    const [submitLoading, setSubmitLoading] = useState(false);

    const [formData, setFormData] = useState({
        _id: '',
        prenom: '',
        nom: '',
        email: '',
        password: '',
        role: 'Gérant',
        storeId: '',
        active: true
    });
    const [pendingUsers, setPendingUsers] = useState([]);

    const fetchUsers = useCallback(async () => {
        setLoading(true);
        try {
            const res = await authAPI.getUsers();
            let allUsers = [];
            if (Array.isArray(res.data)) allUsers = res.data;
            else if (res.data?.data && Array.isArray(res.data.data)) allUsers = res.data.data;
            else if (res.data?.users && Array.isArray(res.data.users)) allUsers = res.data.users;

            setUsers(allUsers.filter(u => u.role?.toUpperCase() !== 'SUPERADMIN' && (u.active || u.role === 'Gérant' || u.role === 'Serveur')));
            setPendingUsers(allUsers.filter(u => !u.active && ['Admin', 'AdminBar'].includes(u.role)));
        } catch (err) {
            console.error("Erreur chargement utilisateurs:", err);
        } finally {
            setLoading(false);
        }
    }, []);

    const fetchBoutiques = useCallback(async () => {
        try {
            const res = await boutiqueAPI.getAll();
            const list = Array.isArray(res.data) ? res.data : (res.data?.data || []);
            setBoutiques(list);
        } catch (err) {
            console.error("Erreur chargement boutiques:", err);
        }
    }, []);

    useEffect(() => {
        fetchUsers();
        fetchBoutiques();
    }, [fetchUsers, fetchBoutiques]);

    useEffect(() => {
        const tab = searchParams.get('tab');
        if (tab && (tab === 'active' || tab === 'pending') && tab !== activeTab) {
            setActiveTab(tab);
        }
    }, [searchParams, activeTab]);

    const handleShowModal = (user = null) => {
        if (user) {
            const parts = (user.nom || '').trim().split(/\s+/);
            const prenom = parts[0] || '';
            const nom = parts.slice(1).join(' ') || '';

            setFormData({
                _id: user._id,
                prenom: prenom,
                nom: nom,
                email: user.email || user.vcEmail || '',
                password: '',
                role: user.role,
                storeId: user.storeId || user.boutique?._id || '',
                active: user.active
            });
            setEditMode(true);
        } else {
            const defaultRole = isSuperAdmin ? 'Admin' : 'Gérant';
            setFormData({
                prenom: '',
                nom: '',
                email: '',
                password: '',
                role: defaultRole,
                storeId: '',
                active: true
            });
            setEditMode(false);
        }
        setShowModal(true);
    };

    const handleSubmit = async (e) => {
        e.preventDefault();

        if (!editMode && formData.role === 'Gérant' && !formData.storeId) {
            return toast.error("Veuillez sélectionner une boutique pour ce gérant.");
        }

        setSubmitLoading(true);
        try {
            if (editMode) {
                const updatePayload = {
                    nom: `${formData.prenom} ${formData.nom}`.trim(),
                    email: formData.email,
                    role: formData.role,
                    active: formData.active,
                    ...(formData.password ? { password: formData.password } : {})
                };
                await authAPI.updateManager(formData._id, updatePayload);
                toast.success("Utilisateur mis à jour avec succès");
            } else {
                if (formData.role === 'Admin' || isSuperAdmin) {
                    await authAPI.register(formData);
                    toast.success("Nouvel administrateur créé avec succès");
                } else {
                    const managerPayload = {
                        nom: formData.nom,
                        prenom: formData.prenom,
                        email: formData.email,
                        telephone: null,
                        password: formData.password,
                        storeId: parseInt(formData.storeId, 10)
                    };
                    await authAPI.createManager(managerPayload);
                    toast.success(`Nouveau ${formData.role} créé et affecté avec succès`);
                }
            }
            setShowModal(false);
            fetchUsers();
        } catch (err) {
            toast.error(err.response?.data?.message || "Erreur lors de la création");
        } finally {
            setSubmitLoading(false);
        }
    };

    const toggleUserStatus = async (user) => {
        const action = user.active ? 'désactiver' : 'réactiver';
        if (window.confirm(`Voulez-vous vraiment ${action} ce compte ?`)) {
            try {
                await authAPI.updateManager(user._id, { active: !user.active });
                toast.info(`Utilisateur ${user.active ? 'suspendu' : 'activé'}`);
                fetchUsers();
            } catch (err) { }
        }
    };

    const handleValidateUser = async (userId) => {
        const cleanId = typeof userId === 'object' ? userId._id : userId;
        if (!cleanId) return toast.error("Identifiant utilisateur manquant.");
        if (window.confirm("Voulez-vous vraiment valider ce compte ? L'utilisateur pourra se connecter.")) {
            try {
                await authAPI.validateUser(cleanId);
                toast.success("Compte utilisateur validé avec succès !");
                setActiveTab('active');
                setSearchParams({ tab: 'active' });
                fetchUsers();
            } catch (err) {
                toast.error(err.response?.data?.message || "Erreur lors de la validation du compte.");
            }
        }
    };

    const handleRejectUser = async (userId) => {
        const cleanId = typeof userId === 'object' ? userId._id : userId;
        if (!cleanId) return toast.error("Identifiant utilisateur manquant.");
        if (window.confirm("Voulez-vous vraiment rejeter ce compte ? Il sera supprimé définitivement.")) {
            try {
                await authAPI.forceDeleteManager(cleanId);
                toast.success("Compte utilisateur rejeté et supprimé.");
                fetchUsers();
            } catch (err) {
                toast.error(err.response?.data?.message || "Erreur lors du rejet du compte.");
            }
        }
    };

    const filteredUsers = users.filter(u =>
        (u.nom?.toLowerCase().includes(searchTerm.toLowerCase()) ||
            u.email?.toLowerCase().includes(searchTerm.toLowerCase())) &&
        u.role !== 'SuperAdmin'
    );

    const currentUserRole = (localStorage.getItem('userRole') || '').trim().toUpperCase();
    const isSuperAdmin = currentUserRole === 'SUPERADMIN';

    return (
        <div className="p-4 animate__animated animate__fadeIn">
            <div className="d-flex flex-column flex-md-row justify-content-between align-items-md-center mb-4 gap-3">
                <div>
                    <h3 className="fw-bold mb-0 text-primary">Gestion des Utilisateurs</h3>
                    <p className="text-muted mb-0">Supervision des administrateurs et gérants du système</p>
                </div>
                <div className="d-flex gap-2">
                    {!isSuperAdmin && (
                        <Button variant="success" className="rounded-pill px-4 shadow-sm fw-bold" onClick={() => handleShowModal()}>
                            <iconify-icon icon="solar:user-plus-bold" className="me-2 align-middle"></iconify-icon>
                            Créer un Gérant
                        </Button>
                    )}
                    {isSuperAdmin && (
                        <Button variant="primary" className="rounded-pill px-4 shadow-sm fw-bold" onClick={() => handleShowModal()}>
                            <iconify-icon icon="solar:user-plus-bold" className="me-2 align-middle"></iconify-icon>
                            Créer un Admin
                        </Button>
                    )}
                </div>
            </div>

            <Card className="border-0 shadow-sm rounded-4 overflow-hidden">
                <Card.Header className="bg-white py-3 border-0">
                    <InputGroup style={{ maxWidth: '400px' }} className="shadow-sm rounded-pill overflow-hidden">
                        <InputGroup.Text className="bg-light border-0">
                            <iconify-icon icon="solar:magnifer-linear"></iconify-icon>
                        </InputGroup.Text>
                        <Form.Control
                            placeholder="Rechercher par nom ou email..."
                            className="bg-light border-0"
                            value={searchTerm}
                            onChange={(e) => setSearchTerm(e.target.value)}
                        />
                    </InputGroup>
                </Card.Header>
                <Card.Body className="p-0">
                    <Tabs
                        activeKey={activeTab}
                        onSelect={(k) => { setActiveTab(k); setSearchParams({ tab: k }); }}
                        id="user-management-tabs"
                        className="mb-3 px-3 pt-3 border-bottom-0"
                    >
                        <Tab eventKey="active" title="Comptes Actifs">
                            <Table responsive hover className="align-middle mb-0">
                                <thead className="bg-light small text-uppercase text-muted">
                                    <tr>
                                        <th className="ps-4 border-0">Utilisateur</th>
                                        <th className="border-0">Rôle</th>
                                        <th className="border-0">Accès Boutique</th>
                                        <th className="border-0">Statut</th>
                                        <th className="pe-4 border-0 text-end">Actions</th>
                                    </tr>
                                </thead>
                                <tbody>
                                    {loading ? (
                                        <tr><td colSpan="5" className="text-center py-5"><Spinner animation="border" variant="primary" /></td></tr>
                                    ) : filteredUsers.length > 0 ? filteredUsers.map(user => (
                                        <tr key={user._id}>
                                            <td className="ps-4 py-3">
                                                <div className="d-flex align-items-center">
                                                    <img src={`https://ui-avatars.com/api/?name=${encodeURIComponent(user.nom)}&background=random&color=fff&rounded=true&size=40`} alt="" className="rounded-circle me-3" />
                                                    <div>
                                                        <div className="fw-bold text-dark">{user.nom}</div>
                                                        <div className="text-muted small">{user.email}</div>
                                                    </div>
                                                </div>
                                            </td>
                                            <td>
                                                <Badge bg={user.role === 'Admin' ? 'primary' : 'info'} pill className="px-3">
                                                    {user.role}
                                                </Badge>
                                            </td>
                                            <td>
                                                {user.role === 'Admin' ? (
                                                    <span className="text-muted italic small">Toutes (Admin)</span>
                                                ) : (
                                                    <span className="fw-medium">{user.boutique?.nom || 'Non assigné'}</span>
                                                )}
                                            </td>
                                            <td>
                                                <Badge bg={user.active ? 'success-subtle' : 'danger-subtle'} text={user.active ? 'success' : 'danger'} pill className="fw-bold">
                                                    {user.active ? 'ACTIF' : 'SUSPENDU'}
                                                </Badge>
                                            </td>
                                            <td className="pe-4 text-end">
                                                <div className="d-flex justify-content-end gap-2">
                                                    <OverlayTrigger overlay={<Tooltip>Modifier</Tooltip>}>
                                                        <Button variant="outline-primary" size="sm" className="rounded-circle p-2" onClick={() => handleShowModal(user)}>
                                                            <iconify-icon icon="solar:pen-new-square-bold" style={{ fontSize: '18px' }}></iconify-icon>
                                                        </Button>
                                                    </OverlayTrigger>
                                                    <OverlayTrigger overlay={<Tooltip>{user.active ? 'Suspendre' : 'Réactiver'}</Tooltip>}>
                                                        <Button variant={user.active ? "outline-danger" : "outline-success"} size="sm" className="rounded-circle p-2" onClick={() => toggleUserStatus(user)}>
                                                            <iconify-icon icon={user.active ? "solar:user-block-bold" : "solar:user-check-bold"} style={{ fontSize: '18px' }}></iconify-icon>
                                                        </Button>
                                                    </OverlayTrigger>
                                                </div>
                                            </td>
                                        </tr>
                                    )) : (
                                        <tr><td colSpan="5" className="text-center py-5 text-muted">Aucun utilisateur trouvé.</td></tr>
                                    )}
                                </tbody>
                            </Table>
                        </Tab>

                        {isSuperAdmin && (
                            <Tab eventKey="pending" title={<span className="d-flex align-items-center">
                                <iconify-icon icon="solar:hourglass-bold" className="me-2"></iconify-icon>
                                Comptes en attente {pendingUsers.length > 0 && <Badge bg="warning" text="dark" pill className="ms-2">{pendingUsers.length}</Badge>}
                            </span>}>
                                <Table responsive hover className="align-middle mb-0">
                                    <thead className="bg-light small text-uppercase text-muted">
                                        <tr>
                                            <th className="ps-4 border-0">Utilisateur</th>
                                            <th className="border-0">Type d'Activité</th>
                                            <th className="border-0">Rôle</th>
                                            <th className="pe-4 border-0 text-end">Actions</th>
                                        </tr>
                                    </thead>
                                    <tbody>
                                        {loading ? (
                                            <tr><td colSpan="3" className="text-center py-5"><Spinner animation="border" variant="primary" /></td></tr>
                                        ) : pendingUsers.length > 0 ? pendingUsers.map(user => (
                                            <tr key={user._id}>
                                                <td className="ps-4 py-3">
                                                    <div className="d-flex align-items-center">
                                                        <img src={`https://ui-avatars.com/api/?name=${encodeURIComponent(user.nom)}&background=random&color=fff&rounded=true&size=40`} alt="" className="rounded-circle me-3" />
                                                        <div>
                                                            <div className="fw-bold text-dark">{user.nom}</div>
                                                            <div className="text-muted small">{user.email}</div>
                                                        </div>
                                                    </div>
                                                </td>
                                                <td>
                                                    <Badge bg={user.businessType === 'Bar' ? 'bar-primary' : 'secondary'} pill className="px-3">
                                                        {user.businessType === 'Bar' ? '🍸 BAR / CLUB' : '📦 MARCHAND'}
                                                    </Badge>
                                                </td>
                                                <td><Badge bg="info" pill className="px-3">{user.role}</Badge></td>
                                                <td className="pe-4 text-end">
                                                    <div className="d-flex justify-content-end gap-2">
                                                        <Button variant="success" size="sm" className="rounded-pill px-3" onClick={() => handleValidateUser(user._id)}>
                                                            <iconify-icon icon="solar:check-circle-bold" className="me-1"></iconify-icon> Valider
                                                        </Button>
                                                        <Button variant="danger" size="sm" className="rounded-pill px-3" onClick={() => handleRejectUser(user._id)}>
                                                            <iconify-icon icon="solar:close-circle-bold" className="me-1"></iconify-icon> Rejeter
                                                        </Button>
                                                    </div>
                                                </td>
                                            </tr>
                                        )) : (
                                            <tr><td colSpan="3" className="text-center py-5 text-muted">Aucun compte en attente de validation.</td></tr>
                                        )}
                                    </tbody>
                                </Table>
                            </Tab>
                        )}
                    </Tabs>
                </Card.Body>
            </Card>

            <Modal show={showModal} onHide={() => setShowModal(false)} centered>
                <Modal.Header closeButton>
                    <Modal.Title className="fw-bold">{editMode ? "Modifier le compte" : `Créer un ${formData.role}`}</Modal.Title>
                </Modal.Header>
                <Form onSubmit={handleSubmit}>
                    <Modal.Body className="py-4">
                        <Form.Group className="mb-3">
                            <Form.Label className="small fw-bold text-muted text-uppercase">Prénom</Form.Label>
                            <Form.Control type="text" value={formData.prenom} onChange={(e) => setFormData({ ...formData, prenom: e.target.value })} required />
                        </Form.Group>
                        <Form.Group className="mb-3">
                            <Form.Label className="small fw-bold text-muted text-uppercase">Nom</Form.Label>
                            <Form.Control type="text" value={formData.nom} onChange={(e) => setFormData({ ...formData, nom: e.target.value })} required />
                        </Form.Group>

                        <Form.Group className="mb-3">
                            <Form.Label className="small fw-bold text-muted text-uppercase">Adresse Email</Form.Label>
                            <Form.Control type="email" value={formData.email} onChange={(e) => setFormData({ ...formData, email: e.target.value })} required />
                        </Form.Group>
                        <Form.Group className="mb-3">
                            <Form.Label className="small fw-bold text-muted text-uppercase">{editMode ? "Nouveau mot de passe (optionnel)" : "Mot de passe temporaire"}</Form.Label>
                            <Form.Control type="password" value={formData.password} onChange={(e) => setFormData({ ...formData, password: e.target.value })} required={!editMode} />
                        </Form.Group>
                        <Form.Group className="mb-3">
                            <Form.Label className="small fw-bold text-muted text-uppercase">Rôle</Form.Label>
                            <Form.Select value={formData.role} onChange={(e) => setFormData({ ...formData, role: e.target.value })} disabled={editMode}>
                                {isSuperAdmin && <option value="Admin">Administrateur</option>}
                                <option value="Gérant">Gérant</option>
                            </Form.Select>
                        </Form.Group>

                        {/* ✅ Champ boutique ajouté (obligatoire pour Gérant) */}
                        {!editMode && formData.role === 'Gérant' && (
                            <Form.Group className="mb-3">
                                <Form.Label className="small fw-bold text-muted text-uppercase">
                                    Boutique <span className="text-danger">*</span>
                                </Form.Label>
                                <Form.Select
                                    value={formData.storeId}
                                    onChange={(e) => setFormData({ ...formData, storeId: e.target.value })}
                                    required
                                >
                                    <option value="">Sélectionner une boutique...</option>
                                    {boutiques.map(b => (
                                        <option key={b._id || b.storeId} value={b._id || b.storeId}>
                                            {b.nom || b.vcStoreName}
                                        </option>
                                    ))}
                                </Form.Select>
                            </Form.Group>
                        )}
                    </Modal.Body>
                    <Modal.Footer className="border-0 pt-0">
                        <Button variant="light" className="rounded-pill px-4" onClick={() => setShowModal(false)}>Annuler</Button>
                        <Button variant="primary" type="submit" className="rounded-pill px-4 fw-bold shadow-sm" disabled={submitLoading}>
                            {submitLoading ? <Spinner size="sm" /> : (editMode ? "Enregistrer" : `Créer le compte`)}
                        </Button>
                    </Modal.Footer>
                </Form>
            </Modal>
        </div>
    );
};

const UsersView = () => {
    const role = String(localStorage.getItem('roleCode') || localStorage.getItem('userRole') || '').trim().toUpperCase();
    return ['SUPER_ADMIN', 'SUPERADMIN'].includes(role) ? <SuperAdminUsersView /> : <LegacyUsersView />;
};
export default UsersView;