// src/components/ProfileView.js
// Composant d'affichage et de gestion du profil utilisateur
// Permet de visualiser et modifier les informations personnelles
// Affiche l'historique des actions et les statistiques personnelles
// Contient les fonctionnalités de changement de mot de passe

// src/components/ProfileView.js
import React, { useState, useEffect } from 'react';
import { Card, Form, Button, Alert, Spinner, Row, Col, InputGroup, ProgressBar, Badge } from 'react-bootstrap';
import { useNavigate } from 'react-router-dom';
import { authAPI } from '../services/api';

const ProfileView = () => {
    const [formData, setFormData] = useState({ vcFirstName: '', vcLastName: '', vcEmail: '', vcPhoneNumber: '', vcAddress: '' });
    const [user, setUser] = useState(null);
    const [loading, setLoading] = useState(true);
    const [saving, setSaving] = useState(false);
    const [message, setMessage] = useState({ type: '', text: '' });

    // États pour le changement de mot de passe
    const [pwdData, setPwdData] = useState({ currentPassword: '', newPassword: '', confirmPassword: '' });
    const [pwdMessage, setPwdMessage] = useState({ type: '', text: '' });
    const [pwdLoading, setPwdLoading] = useState(false);
    const [showCurrentPwd, setShowCurrentPwd] = useState(false);
    const [showNewPwd, setShowNewPwd] = useState(false);
    const [showConfirmPwd, setShowConfirmPwd] = useState(false);
    const [strength, setStrength] = useState({ score: 0, label: '', color: '', progress: 0 });

    const navigate = useNavigate();

    useEffect(() => {
        fetchUserData();
    }, []);

    const fetchUserData = async () => {
        try {
            const response = await authAPI.getCurrentUser();
            const context = response?.data?.data ?? response?.data ?? response;
            const profile = context?.user ?? context?.profile;
            if (!profile?.userId) throw new Error('Profil API invalide.');
            setUser({ ...profile, roleCode: profile.roleCode ?? context.roleCode });
            setFormData({
                vcFirstName: profile.vcFirstName ?? '',
                vcLastName: profile.vcLastName ?? '',
                vcEmail: profile.vcEmail ?? '',
                vcPhoneNumber: profile.vcPhoneNumber ?? '',
                vcAddress: profile.vcAddress ?? ''
            });
        } catch (err) {
            setMessage({ type: 'danger', text: 'Erreur lors du chargement du profil.' });
        } finally {
            setLoading(false);
        }
    };

    const handleChange = (e) => {
        setFormData({ ...formData, [e.target.name]: e.target.value });
    };

    const handleSubmit = async (e) => {
        e.preventDefault();
        if (saving || pwdLoading || !user) return;
        const payload = Object.fromEntries(Object.entries(formData).map(([key, value]) => [key, value.trim()]));
        if (!payload.vcFirstName || !payload.vcLastName || (!payload.vcEmail && !payload.vcPhoneNumber)) {
            return setMessage({ type: 'danger', text: 'Nom, prénom et au moins un email ou téléphone sont obligatoires.' });
        }
        setSaving(true);
        setMessage({ type: '', text: '' });
        try {
            const result = await authAPI.updateProfile(payload);
            const updated = result?.data ?? result;
            setFormData(payload);
            setUser(previous => ({ ...previous, ...payload, ...(updated?.userId ? updated : {}) }));
            setMessage({ type: 'success', text: 'Profil mis à jour avec succès.' });
            // Mise à jour du nom dans le localStorage pour l'affichage immédiat dans le header
            localStorage.setItem('userName', `${payload.vcFirstName} ${payload.vcLastName}`);
            // Optionnel : forcer un rafraîchissement ou utiliser un contexte pour mettre à jour le Header
        } catch (err) {
            setMessage({ type: 'danger', text: err.response?.data?.message || 'Erreur lors de la mise à jour.' });
        } finally {
            setSaving(false);
        }
    };

    const checkPasswordStrength = (password) => {
        let score = 0;
        if (!password) {
            setStrength({ score: 0, label: '', color: '', progress: 0 });
            return;
        }

        if (password.length >= 8) score++;
        if (/[a-z]/.test(password) && /[A-Z]/.test(password)) score++;
        if (/[0-9]/.test(password)) score++;
        if (/[^A-Za-z0-9]/.test(password)) score++;

        let label = 'Faible';
        let color = 'danger';
        let progress = (score / 4) * 100;

        if (score >= 4) {
            label = 'Très fort';
            color = 'success';
        } else if (score === 3) {
            label = 'Fort';
            color = 'primary';
        } else if (score === 2) {
            label = 'Moyen';
            color = 'warning';
        }

        setStrength({ score, label, color, progress });
    };

    const handleNewPasswordChange = (e) => {
        const newPassword = e.target.value;
        setPwdData({ ...pwdData, newPassword });
        checkPasswordStrength(newPassword);
    };

    const handlePasswordChange = async (e) => {
        e.preventDefault();
        if (pwdData.newPassword !== pwdData.confirmPassword) {
            return setPwdMessage({ type: 'danger', text: "Les nouveaux mots de passe ne correspondent pas." });
        }
        if (pwdLoading || saving || !user) return;
        if (pwdData.newPassword.length < 8 || new TextEncoder().encode(pwdData.newPassword).length > 72) {
            return setPwdMessage({ type: 'danger', text: "Le mot de passe doit contenir au moins 8 caractères et au maximum 72 octets." });
        }
        setPwdLoading(true);
        setPwdMessage({ type: '', text: '' });
        try {
            await authAPI.changePassword({
                currentPassword: pwdData.currentPassword,
                newPassword: pwdData.newPassword,
                confirmPassword: pwdData.confirmPassword
            });
            setPwdMessage({ type: 'success', text: "Mot de passe modifié avec succès." });
            setPwdData({ currentPassword: '', newPassword: '', confirmPassword: '' });

            // Le jeton précédent est lié à l'ancien hash du mot de passe.
            ['token', 'userRole', 'userName', 'userId', 'boutiqueId', 'companyId', 'storeId', 'roleCode', 'mustChangePassword'].forEach(key => localStorage.removeItem(key));
            window.location.replace('/login');
        } catch (err) {
            setPwdMessage({ type: 'danger', text: err.response?.data?.message || "Erreur lors du changement de mot de passe." });
        } finally {
            setPwdLoading(false);
        }
    };

    if (loading) return <div className="text-center p-5"><Spinner animation="border" /></div>;

    if (!user) return <Alert variant="danger" className="m-4">{message.text || 'Profil indisponible.'} <Button variant="outline-danger" onClick={() => { setLoading(true); fetchUserData(); }}>Réessayer</Button></Alert>;
    const fullName = [user.vcFirstName, user.vcLastName].filter(Boolean).join(' ');
    const initials = [user.vcFirstName, user.vcLastName].map(v => v?.trim()?.[0] || '').join('').toUpperCase();
    const roleLabel = ({ SUPER_ADMIN: 'Super administrateur', ADMIN: 'Administrateur', MANAGER: 'Gérant', CASHIER: 'Caissier', CAISSIER: 'Caissier' })[user.roleCode] || 'Utilisateur';

    return (
        <div className="p-4">
            <div className="d-flex align-items-center mb-4">
                <Button
                    variant="light"
                    className="me-3 shadow-sm rounded-circle d-flex align-items-center justify-content-center p-0"
                    style={{ width: '45px', height: '45px', backgroundColor: 'var(--bs-body-bg)' }}
                    onClick={() => navigate(-1)}
                    title="Retour"
                >
                    <iconify-icon icon="solar:arrow-left-linear" style={{ fontSize: '24px' }}></iconify-icon>
                </Button>
                <h3 className="fw-bold mb-0 text-body">Mon Profil</h3>
            </div>
            <Row className="justify-content-center">
                <Col md={4} lg={3} className="mb-4">
                    <Card className="border-0 shadow-sm rounded-4 text-center h-100">
                        <Card.Body className="p-4 d-flex flex-column align-items-center justify-content-center">
                            <div className="position-relative mb-3">
                                <div className="rounded-circle bg-primary text-white d-flex align-items-center justify-content-center shadow-sm fs-1 fw-bold" style={{ width: 120, height: 120 }} aria-label="Avatar du profil">{initials}</div>
                            </div>
                            <h4 className="fw-bold mb-1">{fullName}</h4>
                            <p className="text-muted mb-3">{user.vcEmail || user.vcPhoneNumber}</p>
                            <Badge bg="primary" className="px-3 py-2 rounded-pill">
                                {roleLabel}
                            </Badge>

                        </Card.Body>
                    </Card>
                </Col>
                <Col md={8} lg={9}>
                    <Card className="border-0 shadow-sm rounded-4 mb-4">
                        <Card.Body className="p-4">
                            <div className="d-flex align-items-center mb-4">
                                <div className="bg-primary-subtle text-primary rounded-circle d-flex align-items-center justify-content-center me-3" style={{ width: '40px', height: '40px' }}>
                                    <iconify-icon icon="solar:user-id-bold" style={{ fontSize: '20px' }}></iconify-icon>
                                </div>
                                <h5 className="fw-bold mb-0">Informations personnelles</h5>
                            </div>

                            {message.text && <Alert variant={message.type}>{message.text}</Alert>}
                            <Form onSubmit={handleSubmit}>
                                <Row>
                                    {[
                                        ['vcFirstName', 'Prénom', 'text', 50, true, 'solar:user-linear'],
                                        ['vcLastName', 'Nom', 'text', 50, true, 'solar:user-linear'],
                                        ['vcEmail', 'Email', 'email', 100, false, 'solar:letter-linear'],
                                        ['vcPhoneNumber', 'Téléphone', 'tel', 20, false, 'solar:phone-linear'],
                                        ['vcAddress', 'Adresse', 'text', 150, false, 'solar:map-point-linear']
                                    ].map(([name, label, type, maxLength, required, icon]) => (
                                        <Col md={name === 'vcAddress' ? 12 : 6} key={name}>
                                            <Form.Group className="mb-3" controlId={`profile-${name}`}>
                                                <Form.Label>{label}</Form.Label>
                                                <InputGroup>
                                                    <InputGroup.Text className="bg-body-tertiary border-end-0"><iconify-icon icon={icon} /></InputGroup.Text>
                                                    <Form.Control name={name} type={type} value={formData[name]} onChange={handleChange} maxLength={maxLength} required={required} disabled={saving || pwdLoading} className="border-start-0 bg-body-tertiary" />
                                                </InputGroup>
                                            </Form.Group>
                                        </Col>
                                    ))}
                                </Row>
                                <div className="d-flex justify-content-end">
                                    <Button variant="primary" type="submit" disabled={saving || pwdLoading} className="px-4 rounded-pill">
                                        {saving ? <Spinner size="sm" animation="border" /> : <>
                                            <iconify-icon icon="solar:disk-bold" className="me-2 align-middle"></iconify-icon>
                                            Enregistrer
                                        </>}
                                    </Button>
                                </div>
                            </Form>
                        </Card.Body>
                    </Card>

                    <Card className="border-0 shadow-sm rounded-4">
                        <Card.Body className="p-4">
                            <div className="d-flex align-items-center mb-4">
                                <div className="bg-warning-subtle text-warning rounded-circle d-flex align-items-center justify-content-center me-3" style={{ width: '40px', height: '40px' }}>
                                    <iconify-icon icon="solar:shield-keyhole-bold" style={{ fontSize: '20px' }}></iconify-icon>
                                </div>
                                <h5 className="fw-bold mb-0">Sécurité</h5>
                            </div>

                            {pwdMessage.text && <Alert variant={pwdMessage.type}>{pwdMessage.text}</Alert>}
                            <Form onSubmit={handlePasswordChange}>
                                <Row>
                                    <Col md={12}>
                                        <Form.Group className="mb-3">
                                            <Form.Label>Mot de passe actuel</Form.Label>
                                            <InputGroup>
                                                <InputGroup.Text className="bg-body-tertiary border-end-0">
                                                    <iconify-icon icon="solar:key-linear"></iconify-icon>
                                                </InputGroup.Text>
                                                <Form.Control
                                                    type={showCurrentPwd ? "text" : "password"}
                                                    required
                                                    autoComplete="current-password"
                                                    value={pwdData.currentPassword}
                                                    onChange={(e) => setPwdData({ ...pwdData, currentPassword: e.target.value })}
                                                    className="border-start-0 bg-body-tertiary"
                                                />
                                                <Button variant="outline-secondary" className="bg-body-tertiary border-start-0" type="button" aria-label="Afficher ou masquer le mot de passe" onClick={() => setShowCurrentPwd(!showCurrentPwd)}>
                                                    <iconify-icon icon={showCurrentPwd ? "solar:eye-bold" : "solar:eye-closed-bold"}></iconify-icon>
                                                </Button>
                                            </InputGroup>
                                        </Form.Group>
                                    </Col>
                                    <Col md={6}>
                                        <Form.Group className="mb-3">
                                            <Form.Label>Nouveau mot de passe</Form.Label>
                                            <InputGroup>
                                                <InputGroup.Text className="bg-body-tertiary border-end-0">
                                                    <iconify-icon icon="solar:lock-password-linear"></iconify-icon>
                                                </InputGroup.Text>
                                                <Form.Control
                                                    type={showNewPwd ? "text" : "password"}
                                                    required
                                                    minLength={8}
                                                    autoComplete="new-password"
                                                    value={pwdData.newPassword}
                                                    onChange={handleNewPasswordChange}
                                                    className="border-start-0 bg-body-tertiary"
                                                />
                                                <Button variant="outline-secondary" className="bg-body-tertiary border-start-0" type="button" aria-label="Afficher ou masquer le mot de passe" onClick={() => setShowNewPwd(!showNewPwd)}>
                                                    <iconify-icon icon={showNewPwd ? "solar:eye-bold" : "solar:eye-closed-bold"}></iconify-icon>
                                                </Button>
                                            </InputGroup>
                                            {pwdData.newPassword && (
                                                <div className="mt-2">
                                                    <ProgressBar
                                                        now={strength.progress}
                                                        variant={strength.color}
                                                        style={{ height: '6px', borderRadius: '10px' }}
                                                    />
                                                    <small className={`text-${strength.color} fw-bold mt-1 d-block`}>{strength.label}</small>
                                                </div>
                                            )}
                                        </Form.Group>
                                    </Col>
                                    <Col md={6}>
                                        <Form.Group className="mb-4">
                                            <Form.Label>Confirmer le nouveau mot de passe</Form.Label>
                                            <InputGroup>
                                                <InputGroup.Text className="bg-body-tertiary border-end-0">
                                                    <iconify-icon icon="solar:check-circle-linear"></iconify-icon>
                                                </InputGroup.Text>
                                                <Form.Control
                                                    type={showConfirmPwd ? "text" : "password"}
                                                    required
                                                    autoComplete="new-password"
                                                    value={pwdData.confirmPassword}
                                                    onChange={(e) => setPwdData({ ...pwdData, confirmPassword: e.target.value })}
                                                    className="border-start-0 bg-body-tertiary"
                                                />
                                                <Button variant="outline-secondary" className="bg-body-tertiary border-start-0" type="button" aria-label="Afficher ou masquer le mot de passe" onClick={() => setShowConfirmPwd(!showConfirmPwd)}>
                                                    <iconify-icon icon={showConfirmPwd ? "solar:eye-bold" : "solar:eye-closed-bold"}></iconify-icon>
                                                </Button>
                                            </InputGroup>
                                        </Form.Group>
                                    </Col>
                                </Row>
                                <div className="d-flex justify-content-end">
                                    <Button variant="warning" type="submit" disabled={pwdLoading || saving} className="text-white fw-bold px-4 rounded-pill">
                                        {pwdLoading ? <Spinner size="sm" animation="border" /> : <>
                                            <iconify-icon icon="solar:refresh-circle-bold" className="me-2 align-middle"></iconify-icon>
                                            Changer le mot de passe
                                        </>}
                                    </Button>
                                </div>
                            </Form>
                        </Card.Body>
                    </Card>
                </Col>
            </Row>
        </div>
    );
};

export default ProfileView;
