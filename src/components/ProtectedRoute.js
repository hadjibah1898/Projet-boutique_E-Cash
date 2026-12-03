import React from 'react';
import { Navigate } from 'react-router-dom';

const HOME_PATHS = {
    SUPER_ADMIN: '/admin',
    ADMIN: '/admin',
    MANAGER: '/gerant',
    CASHIER: '/caissier'
};

const normalizeRole = (value) => {
    const role = String(value || '').trim().toUpperCase();
    return role === 'CAISSIER' ? 'CASHIER' : role;
};

const ProtectedRoute = ({
    userRole,
    requiredRole,
    children
}) => {
    const token = localStorage.getItem('token');
    const role = normalizeRole(userRole);

    // Vérification de la session et du rôle.
    if (
        !token ||
        !Object.prototype.hasOwnProperty.call(HOME_PATHS, role)
    ) {
        return <Navigate to="/login" replace />;
    }

    // Rôles autorisés pour la route.
    const allowedRoles = (
        Array.isArray(requiredRole)
            ? requiredRole
            : [requiredRole]
    ).map(normalizeRole);

    // Aucun rôle ne bénéficie d'un accès illimité.
    if (!allowedRoles.includes(role)) {
        return <Navigate to={HOME_PATHS[role]} replace />;
    }

    return children;
};

export default ProtectedRoute;