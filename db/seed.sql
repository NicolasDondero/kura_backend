-- ============================================================================
-- Seed de desarrollo (SOLO datos ficticios — NO ejecutar en producción)
-- Uso:
--   npm run db:seed:local
--   npm run db:seed:dev
-- ============================================================================

INSERT OR IGNORE INTO clinicas (
  id, nombre, slug, direccion, telefono, timezone, activa
) VALUES (
  '00000000-0000-4000-8000-000000000001',
  'Consultorio Demo Kura',
  'consultorio-demo',
  'Av. Rivadavia 1234, CABA',
  '+5491155550000',
  'America/Argentina/Buenos_Aires',
  1
);

-- Usuarios ficticios (password_hash de marcador: reemplazar por hash real en api-rest)
INSERT OR IGNORE INTO usuarios (
  id, clinica_id, nombre, email, password_hash, rol, especialidad, activo
) VALUES
  (
    '00000000-0000-4000-8000-000000000010',
    '00000000-0000-4000-8000-000000000001',
    'Admin Demo',
    'admin@demo.kura.local',
    '$2a$10$DEMO_HASH_NO_USAR_EN_PROD_XXXXXXXXXXXXXXXXXXXXXXXXXXX',
    'admin',
    NULL,
    1
  ),
  (
    '00000000-0000-4000-8000-000000000011',
    '00000000-0000-4000-8000-000000000001',
    'Dra. Ana Demo',
    'ana.demo@demo.kura.local',
    '$2a$10$DEMO_HASH_NO_USAR_EN_PROD_XXXXXXXXXXXXXXXXXXXXXXXXXXX',
    'medico',
    'Clínica Médica',
    1
  ),
  (
    '00000000-0000-4000-8000-000000000012',
    '00000000-0000-4000-8000-000000000001',
    'Recepción Demo',
    'recepcion@demo.kura.local',
    '$2a$10$DEMO_HASH_NO_USAR_EN_PROD_XXXXXXXXXXXXXXXXXXXXXXXXXXX',
    'recepcionista',
    NULL,
    1
  );

-- Pacientes ficticios
INSERT OR IGNORE INTO pacientes (
  id, clinica_id, nombre, apellido, dni, telefono, email, fecha_nacimiento, obra_social, numero_afiliado
) VALUES
  (
    '00000000-0000-4000-8000-000000000020',
    '00000000-0000-4000-8000-000000000001',
    'Juan',
    'Pérez Demo',
    '30111222',
    '+5491155551111',
    'juan.demo@example.com',
    '1990-05-12',
    'OSDE',
    '1234567890'
  ),
  (
    '00000000-0000-4000-8000-000000000021',
    '00000000-0000-4000-8000-000000000001',
    'María',
    'Gómez Demo',
    '34999888',
    '+5491155552222',
    NULL,
    '1994-11-23',
    'Particular',
    NULL
  );
