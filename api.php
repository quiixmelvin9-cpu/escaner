<?php
header('Content-Type: application/json');
header('Access-Control-Allow-Origin: *');
header('Access-Control-Allow-Methods: GET, POST, PUT, DELETE, OPTIONS');
header('Access-Control-Allow-Headers: Content-Type, Authorization');

if ($_SERVER['REQUEST_METHOD'] === 'OPTIONS') {
    exit;
}

mysqli_report(MYSQLI_REPORT_ERROR | MYSQLI_REPORT_STRICT);

$conn = new mysqli('localhost', 'root', '', 'escuela_db');
$conn->set_charset('utf8mb4');

$method = $_SERVER['REQUEST_METHOD'];
$path = trim(urldecode($_GET['path'] ?? ''), '/');
if (str_starts_with($path, 'api/')) {
    $path = substr($path, 4);
}
$parts = $path === '' ? [] : explode('/', $path);
$body = json_decode(file_get_contents('php://input'), true) ?? [];
$usuario = currentUser();

function jsonResponse($data, $status = 200) {
    http_response_code($status);
    echo json_encode($data);
    exit;
}

function rows($result) {
    return $result->fetch_all(MYSQLI_ASSOC);
}

function one($result) {
    $row = $result->fetch_assoc();
    return $row ?: null;
}

function tokenFor($user) {
    return base64_encode(json_encode([
        'id' => (int)$user['id'],
        'nombre' => $user['nombre'],
        'rol' => $user['rol']
    ]));
}

function currentUser() {
    $headers = getallheaders();
    $auth = $headers['Authorization'] ?? $headers['authorization'] ?? '';
    if (!str_starts_with($auth, 'Bearer ')) return null;
    $json = base64_decode(substr($auth, 7), true);
    return $json ? json_decode($json, true) : null;
}

function requireAuth($usuario) {
    if (!$usuario) jsonResponse(['error' => 'Token inválido'], 401);
}

function requireRole($usuario, ...$roles) {
    requireAuth($usuario);
    if (!in_array($usuario['rol'], $roles)) jsonResponse(['error' => 'Sin permisos'], 403);
}

function professorCourse($conn, $profesorId, $cursoId) {
    $stmt = $conn->prepare('SELECT id FROM curso_profesor WHERE profesor_id = ? AND curso_id = ?');
    $stmt->bind_param('ii', $profesorId, $cursoId);
    $stmt->execute();
    return one($stmt->get_result()) !== null;
}

function normalizeAttendanceToken($value) {
    $raw = trim((string)$value);
    if ($raw === '') return '';

    $decodedJson = json_decode($raw, true);
    if (is_array($decodedJson)) {
        foreach (['token', 'qr_token', 'codigo', 'code', 'data'] as $key) {
            if (!empty($decodedJson[$key])) return trim((string)$decodedJson[$key]);
        }
    }

    $urlParts = parse_url($raw);
    if ($urlParts && isset($urlParts['query'])) {
        parse_str($urlParts['query'], $query);
        foreach (['token', 'qr_token', 'codigo', 'code', 'data'] as $key) {
            if (!empty($query[$key])) return trim((string)$query[$key]);
        }
    }

    if (preg_match('/(?:token|qr_token|codigo|code|data)=([^&\s]+)/i', $raw, $matches)) {
        return trim(urldecode($matches[1]));
    }

    return $raw;
}

// ===== MODULO CARRERAS =====
function ensureCarrerasModulo($conn) {
    $conn->query("CREATE TABLE IF NOT EXISTS carreras (
        id INT AUTO_INCREMENT PRIMARY KEY,
        nombre VARCHAR(100) UNIQUE NOT NULL,
        descripcion TEXT,
        activo TINYINT DEFAULT 1,
        creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    ) ENGINE=InnoDB");

    $conn->query("CREATE TABLE IF NOT EXISTS carrera_profesor (
        id INT AUTO_INCREMENT PRIMARY KEY,
        carrera_id INT NOT NULL,
        profesor_id INT NOT NULL,
        UNIQUE KEY unico_carrera_profesor (carrera_id, profesor_id),
        FOREIGN KEY (carrera_id) REFERENCES carreras(id),
        FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    ) ENGINE=InnoDB");

    $carreraActivoColumns = $conn->query("SHOW COLUMNS FROM carreras LIKE 'activo'");
    if ($carreraActivoColumns->num_rows === 0) {
        $conn->query('ALTER TABLE carreras ADD COLUMN activo TINYINT DEFAULT 1 AFTER descripcion');
    }

    $columns = $conn->query("SHOW COLUMNS FROM usuarios LIKE 'carrera_id'");
    if ($columns->num_rows === 0) {
        $conn->query('ALTER TABLE usuarios ADD COLUMN carrera_id INT NULL AFTER rol');
    }

    $qrColumns = $conn->query("SHOW COLUMNS FROM usuarios LIKE 'qr_code'");
    if ($qrColumns->num_rows === 0) {
        $conn->query('ALTER TABLE usuarios ADD COLUMN qr_code LONGTEXT AFTER password_visible');
    }

    $cursoColumns = $conn->query("SHOW COLUMNS FROM cursos LIKE 'carrera_id'");
    if ($cursoColumns->num_rows === 0) {
        $conn->query('ALTER TABLE cursos ADD COLUMN carrera_id INT NULL AFTER id');
    }

    $conn->query("CREATE TABLE IF NOT EXISTS sesiones_asistencia (
        id INT AUTO_INCREMENT PRIMARY KEY,
        clase_id INT NOT NULL,
        profesor_id INT NOT NULL,
        abierta_en DATETIME DEFAULT CURRENT_TIMESTAMP,
        cerrada_en DATETIME,
        activa TINYINT DEFAULT 1,
        FOREIGN KEY (clase_id) REFERENCES clases(id),
        FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    ) ENGINE=InnoDB");

    $total = one($conn->query('SELECT COUNT(*) AS total FROM carreras'));
    if ((int)$total['total'] === 0) {
        $conn->query("INSERT IGNORE INTO carreras
        (nombre, descripcion)
        VALUES
        (
          'Computación',
          'Carrera orientada al desarrollo de software, programación, bases de datos, redes y tecnologías informáticas.'
        ),
        (
          'Electrónica',
          'Carrera orientada a circuitos electrónicos, sistemas digitales, mantenimiento y tecnología eléctrica.'
        )");
    }

    $computacion = one($conn->query("SELECT id FROM carreras WHERE nombre = 'Computación' LIMIT 1"));
    if ($computacion) {
        $stmt = $conn->prepare('UPDATE usuarios SET carrera_id = ? WHERE rol = ? AND carrera_id IS NULL');
        $rol = 'alumno';
        $stmt->bind_param('is', $computacion['id'], $rol);
        $stmt->execute();

        $stmt = $conn->prepare('UPDATE cursos SET carrera_id = ? WHERE carrera_id IS NULL');
        $stmt->bind_param('i', $computacion['id']);
        $stmt->execute();
    }
}

ensureCarrerasModulo($conn);

try {
    if ($path === 'auth/login' && $method === 'POST') {
        $stmt = $conn->prepare('SELECT id, nombre, email, password_visible, rol, activo FROM usuarios WHERE email = ? AND activo = 1');
        $stmt->bind_param('s', $body['email']);
        $stmt->execute();
        $user = one($stmt->get_result());
        if (!$user || ($body['password'] ?? '') !== ($user['password_visible'] ?? '')) {
            jsonResponse(['error' => 'Credenciales inválidas'], 401);
        }
        $payload = ['id' => (int)$user['id'], 'nombre' => $user['nombre'], 'rol' => $user['rol']];
        jsonResponse(['token' => tokenFor($payload), 'usuario' => $payload]);
    }

    if (($parts[0] ?? '') === 'usuarios') {
        requireRole($usuario, 'administrador');
        if ($method === 'GET' && count($parts) === 1) {
            if (isset($_GET['rol'])) {
                $stmt = $conn->prepare('SELECT u.id, u.nombre, u.email, u.password_visible, u.rol, u.carrera_id, c.nombre AS carrera, u.activo, u.creado_en FROM usuarios u LEFT JOIN carreras c ON c.id = u.carrera_id WHERE u.rol = ? ORDER BY u.id DESC');
                $stmt->bind_param('s', $_GET['rol']);
                $stmt->execute();
                jsonResponse(rows($stmt->get_result()));
            }
            jsonResponse(rows($conn->query('SELECT u.id, u.nombre, u.email, u.password_visible, u.rol, u.carrera_id, c.nombre AS carrera, u.activo, u.creado_en FROM usuarios u LEFT JOIN carreras c ON c.id = u.carrera_id ORDER BY u.id DESC')));
        }
        if ($method === 'POST') {
            $hash = password_hash($body['password'], PASSWORD_DEFAULT);
            if (($body['rol'] ?? '') === 'alumno' && !empty($body['carrera_id'])) {
                $carreraId = (int)$body['carrera_id'];
                $stmt = $conn->prepare('INSERT INTO usuarios (nombre, email, password_hash, password_visible, rol, carrera_id) VALUES (?, ?, ?, ?, ?, ?)');
                $stmt->bind_param('sssssi', $body['nombre'], $body['email'], $hash, $body['password'], $body['rol'], $carreraId);
            } else {
                $carreraId = null;
                $stmt = $conn->prepare('INSERT INTO usuarios (nombre, email, password_hash, password_visible, rol) VALUES (?, ?, ?, ?, ?)');
                $stmt->bind_param('sssss', $body['nombre'], $body['email'], $hash, $body['password'], $body['rol']);
            }
            $stmt->execute();
            jsonResponse(['id' => $stmt->insert_id, 'nombre' => $body['nombre'], 'email' => $body['email'], 'password_visible' => $body['password'], 'rol' => $body['rol'], 'carrera_id' => $carreraId, 'activo' => 1], 201);
        }
        if ($method === 'PUT') {
            $stmt = $conn->prepare('UPDATE usuarios SET nombre = ?, email = ?, rol = ?, activo = ? WHERE id = ?');
            $stmt->bind_param('sssii', $body['nombre'], $body['email'], $body['rol'], $body['activo'], $parts[1]);
            $stmt->execute();
            jsonResponse(['message' => 'Usuario actualizado']);
        }
        if ($method === 'DELETE') {
            $stmt = $conn->prepare('DELETE FROM usuarios WHERE id = ?');
            $stmt->bind_param('i', $parts[1]);
            $stmt->execute();
            jsonResponse(['message' => 'Usuario eliminado']);
        }
    }

    if (($parts[0] ?? '') === 'cursos' && count($parts) === 1) {
        requireAuth($usuario);
        if ($method === 'GET') jsonResponse(rows($conn->query('SELECT c.id, c.carrera_id, c.nombre, c.descripcion, c.activo, ca.nombre AS carrera FROM cursos c LEFT JOIN carreras ca ON ca.id = c.carrera_id ORDER BY c.id DESC')));
        requireRole($usuario, 'administrador');
        if ($method === 'POST') {
            $carreraId = $body['carrera_id'] ?? null;
            $stmt = $conn->prepare('INSERT INTO cursos (carrera_id, nombre, descripcion) VALUES (?, ?, ?)');
            $stmt->bind_param('iss', $carreraId, $body['nombre'], $body['descripcion']);
            $stmt->execute();
            jsonResponse(['id' => $stmt->insert_id], 201);
        }
    }

    if (($parts[0] ?? '') === 'cursos' && isset($parts[1]) && count($parts) === 2) {
        requireRole($usuario, 'administrador', 'profesor');
        if ($method === 'PUT') {
            $carreraId = $body['carrera_id'] ?? null;
            $stmt = $conn->prepare('UPDATE cursos SET carrera_id = ?, nombre = ?, descripcion = ?, activo = ? WHERE id = ?');
            $stmt->bind_param('issii', $carreraId, $body['nombre'], $body['descripcion'], $body['activo'], $parts[1]);
            $stmt->execute();
            jsonResponse(['message' => 'Curso actualizado']);
        }
        if ($method === 'DELETE') {
            requireRole($usuario, 'administrador');
            $stmt = $conn->prepare('DELETE FROM cursos WHERE id = ?');
            $stmt->bind_param('i', $parts[1]);
            $stmt->execute();
            jsonResponse(['message' => 'Curso eliminado']);
        }
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'horarios') {
        requireAuth($usuario);
        if ($method === 'GET') {
            $stmt = $conn->prepare('SELECT id, curso_id, dia, hora_inicio, hora_fin, aula FROM horarios WHERE curso_id = ? ORDER BY hora_inicio');
            $stmt->bind_param('i', $parts[1]);
            $stmt->execute();
            jsonResponse(rows($stmt->get_result()));
        }
        requireRole($usuario, 'administrador');
        if ($method === 'POST') {
            $stmt = $conn->prepare('INSERT INTO horarios (curso_id, dia, hora_inicio, hora_fin, aula) VALUES (?, ?, ?, ?, ?)');
            $stmt->bind_param('issss', $parts[1], $body['dia'], $body['hora_inicio'], $body['hora_fin'], $body['aula']);
            $stmt->execute();
            jsonResponse(['id' => $stmt->insert_id], 201);
        }
    }

    if (($parts[0] ?? '') === 'horarios' && $method === 'DELETE') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('DELETE FROM horarios WHERE id = ?');
        $stmt->bind_param('i', $parts[1]);
        $stmt->execute();
        jsonResponse(['message' => 'Horario eliminado']);
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'alumnos' && $method === 'GET') {
        requireRole($usuario, 'administrador', 'profesor');
        $stmt = $conn->prepare("SELECT DISTINCT u.id, u.nombre, u.email FROM cursos c INNER JOIN usuarios u ON u.rol = 'alumno' LEFT JOIN curso_alumno ca ON ca.alumno_id = u.id AND ca.curso_id = c.id WHERE c.id = ? AND (u.carrera_id = c.carrera_id OR ca.id IS NOT NULL) ORDER BY u.nombre");
        $stmt->bind_param('i', $parts[1]);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'profesores' && $method === 'GET') {
        requireRole($usuario, 'administrador', 'profesor');
        $stmt = $conn->prepare('SELECT u.id, u.nombre, u.email FROM curso_profesor cp INNER JOIN usuarios u ON cp.profesor_id = u.id WHERE cp.curso_id = ? ORDER BY u.nombre');
        $stmt->bind_param('i', $parts[1]);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'asignar-profesor') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('INSERT IGNORE INTO curso_profesor (curso_id, profesor_id) VALUES (?, ?)');
        $stmt->bind_param('ii', $parts[1], $body['profesor_id']);
        $stmt->execute();
        jsonResponse(['message' => 'Profesor asignado'], 201);
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'asignar-alumno') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('INSERT IGNORE INTO curso_alumno (curso_id, alumno_id) VALUES (?, ?)');
        $stmt->bind_param('ii', $parts[1], $body['alumno_id']);
        $stmt->execute();
        jsonResponse(['message' => 'Alumno asignado'], 201);
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'quitar-profesor') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('DELETE FROM curso_profesor WHERE curso_id = ? AND profesor_id = ?');
        $stmt->bind_param('ii', $parts[1], $parts[3]);
        $stmt->execute();
        jsonResponse(['message' => 'Profesor quitado']);
    }

    if (($parts[0] ?? '') === 'cursos' && ($parts[2] ?? '') === 'quitar-alumno') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('DELETE FROM curso_alumno WHERE curso_id = ? AND alumno_id = ?');
        $stmt->bind_param('ii', $parts[1], $parts[3]);
        $stmt->execute();
        jsonResponse(['message' => 'Alumno quitado']);
    }

    if ($path === 'profesor/cursos') {
        requireRole($usuario, 'profesor');
        $stmt = $conn->prepare('SELECT c.id, c.carrera_id, c.nombre, c.descripcion, ca.nombre AS carrera FROM curso_profesor cp INNER JOIN cursos c ON cp.curso_id = c.id LEFT JOIN carreras ca ON ca.id = c.carrera_id WHERE cp.profesor_id = ? ORDER BY ca.nombre, c.nombre');
        $stmt->bind_param('i', $usuario['id']);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'clases' && $method === 'POST') {
        requireRole($usuario, 'profesor');
        if (!professorCourse($conn, $usuario['id'], $body['curso_id'])) jsonResponse(['error' => 'Sin permisos'], 403);
        $fecha = $body['fecha'] ?? '';
        // Normalize fecha if it's sent as dd/mm/yyyy
        if (strpos($fecha, '/') !== false) {
            $parts = explode('/', $fecha);
            if (count($parts) === 3) {
                list($d, $m, $y) = $parts;
                $fecha = sprintf('%04d-%02d-%02d', (int)$y, (int)$m, (int)$d);
            }
        }
        $horaInicio = $body['hora_inicio'] ?? '';
        $ventana = (int)($body['ventana_minutos'] ?? 15);
        $hoy = date('Y-m-d');
        $fechaHora = DateTime::createFromFormat('Y-m-d H:i', "$fecha $horaInicio");
        if (!$fechaHora) jsonResponse(['error' => 'Fecha u hora inválida.'], 400);
        // Only prevent creating attendance for past dates. Allow creating for
        // the current date regardless of the specific hour chosen.
        if ($fecha < $hoy) jsonResponse(['error' => 'No puedes crear asistencia en una fecha pasada.'], 400);
        if ($ventana < 1) jsonResponse(['error' => 'La ventana de tiempo debe ser de al menos 1 minuto.'], 400);
        $stmt = $conn->prepare('INSERT INTO clases (curso_id, profesor_id, fecha, hora_inicio, ventana_minutos) VALUES (?, ?, ?, ?, ?)');
        $stmt->bind_param('iissi', $body['curso_id'], $usuario['id'], $fecha, $horaInicio, $ventana);
        $stmt->execute();
        jsonResponse(['id' => $stmt->insert_id, 'ventana_minutos' => $ventana], 201);
    }

    if (($parts[0] ?? '') === 'clases' && ($parts[2] ?? '') === 'generar-qr') {
        requireRole($usuario, 'profesor');
        jsonResponse(['error' => 'El profesor ya no genera QR. Debe abrir una sesion y escanear el QR permanente del alumno.'], 410);
    }

    if ($path === 'sesiones/abrir' && $method === 'POST') {
        requireRole($usuario, 'profesor');
        $claseId = (int)($body['clase_id'] ?? 0);
        $stmt = $conn->prepare('SELECT cl.id, cl.curso_id FROM clases cl INNER JOIN curso_profesor cp ON cp.curso_id = cl.curso_id WHERE cl.id = ? AND cp.profesor_id = ?');
        $stmt->bind_param('ii', $claseId, $usuario['id']);
        $stmt->execute();
        $clase = one($stmt->get_result());
        if (!$clase) jsonResponse(['error' => 'Clase no encontrada o sin permisos'], 404);

        $stmt = $conn->prepare('UPDATE sesiones_asistencia SET activa = 0, cerrada_en = NOW() WHERE clase_id = ? AND activa = 1');
        $stmt->bind_param('i', $claseId);
        $stmt->execute();

        $stmt = $conn->prepare('INSERT INTO sesiones_asistencia (clase_id, profesor_id) VALUES (?, ?)');
        $stmt->bind_param('ii', $claseId, $usuario['id']);
        $stmt->execute();
        $sesionId = $stmt->insert_id;

        $stmt = $conn->prepare('SELECT id AS sesion_id, clase_id, abierta_en FROM sesiones_asistencia WHERE id = ?');
        $stmt->bind_param('i', $sesionId);
        $stmt->execute();
        jsonResponse(one($stmt->get_result()), 201);
    }

    if (($parts[0] ?? '') === 'sesiones' && ($parts[2] ?? '') === 'cerrar' && $method === 'POST') {
        requireRole($usuario, 'profesor');
        $sesionId = (int)$parts[1];
        $stmt = $conn->prepare('UPDATE sesiones_asistencia SET activa = 0, cerrada_en = NOW() WHERE id = ? AND profesor_id = ?');
        $stmt->bind_param('ii', $sesionId, $usuario['id']);
        $stmt->execute();
        jsonResponse(['message' => 'Sesion cerrada']);
    }

    if (($parts[0] ?? '') === 'sesiones' && ($parts[2] ?? '') === 'registrar' && $method === 'POST') {
        requireRole($usuario, 'profesor');
        $sesionId = (int)$parts[1];
        $qrData = trim((string)($body['qr_data'] ?? ''));
        $payload = json_decode($qrData, true);
        if (!is_array($payload)) jsonResponse(['error' => 'QR de alumno invalido'], 400);
        $alumnoId = (int)($payload['alumno_id'] ?? $payload['id'] ?? 0);
        if ($alumnoId <= 0) jsonResponse(['error' => 'QR de alumno invalido'], 400);

        $stmt = $conn->prepare('SELECT s.id, s.clase_id, cl.curso_id, c.carrera_id FROM sesiones_asistencia s INNER JOIN clases cl ON cl.id = s.clase_id INNER JOIN cursos c ON c.id = cl.curso_id WHERE s.id = ? AND s.profesor_id = ? AND s.activa = 1');
        $stmt->bind_param('ii', $sesionId, $usuario['id']);
        $stmt->execute();
        $sesion = one($stmt->get_result());
        if (!$sesion) jsonResponse(['error' => 'La sesion no existe o ya esta cerrada'], 400);

        $stmt = $conn->prepare("SELECT DISTINCT u.id, u.nombre FROM usuarios u LEFT JOIN curso_alumno ca ON ca.alumno_id = u.id AND ca.curso_id = ? WHERE u.id = ? AND u.rol = 'alumno' AND (u.carrera_id = ? OR ca.id IS NOT NULL)");
        $stmt->bind_param('iii', $sesion['curso_id'], $alumnoId, $sesion['carrera_id']);
        $stmt->execute();
        $alumno = one($stmt->get_result());
        if (!$alumno) jsonResponse(['error' => 'El alumno no pertenece al curso de esta sesion'], 403);

        $stmt = $conn->prepare('SELECT id FROM asistencias WHERE alumno_id = ? AND clase_id = ?');
        $stmt->bind_param('ii', $alumnoId, $sesion['clase_id']);
        $stmt->execute();
        if (one($stmt->get_result())) jsonResponse(['ok' => false, 'mensaje' => 'Ya registrado']);

        $estado = 'presente';
        $stmt = $conn->prepare('INSERT INTO asistencias (alumno_id, clase_id, estado) VALUES (?, ?, ?)');
        $stmt->bind_param('iis', $alumnoId, $sesion['clase_id'], $estado);
        $stmt->execute();
        $registroId = $stmt->insert_id;

        $stmt = $conn->prepare('SELECT hora_registro FROM asistencias WHERE id = ?');
        $stmt->bind_param('i', $registroId);
        $stmt->execute();
        $registro = one($stmt->get_result());
        jsonResponse(['ok' => true, 'alumno' => $alumno['nombre'], 'hora' => $registro['hora_registro']], 201);
    }

    if (($parts[0] ?? '') === 'clases' && ($parts[2] ?? '') === 'alumnos') {
        requireRole($usuario, 'profesor', 'administrador');
        $stmt = $conn->prepare("SELECT DISTINCT u.id, u.nombre, COALESCE(a.estado, 'ausente') AS estado, a.hora_registro FROM clases cl INNER JOIN cursos c ON c.id = cl.curso_id INNER JOIN usuarios u ON u.rol = 'alumno' LEFT JOIN curso_alumno ca ON ca.alumno_id = u.id AND ca.curso_id = cl.curso_id LEFT JOIN asistencias a ON a.alumno_id = u.id AND a.clase_id = cl.id WHERE cl.id = ? AND (u.carrera_id = c.carrera_id OR ca.id IS NOT NULL) ORDER BY u.nombre");
        $stmt->bind_param('i', $parts[1]);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'asistencias/registrar') {
        requireRole($usuario, 'alumno');
        $rawToken = trim((string)($body['token'] ?? ''));
        $decoded = json_decode($rawToken, true);
        if (is_array($decoded) && ($decoded['tipo'] ?? '') === 'alumno') {
            jsonResponse(['error' => 'Ese es el QR del alumno. Para tomar asistencia debes escanear el QR de asistencia que genera el profesor.'], 400);
        }
        $attendanceToken = normalizeAttendanceToken($rawToken);
        $stmt = $conn->prepare('SELECT * FROM qr_tokens WHERE token = ?');
        $stmt->bind_param('s', $attendanceToken);
        $stmt->execute();
        $qr = one($stmt->get_result());
        if (!$qr) jsonResponse(['error' => 'QR inválido. Primero genera el QR desde el panel del profesor en Asistencia.'], 400);
        $stmt = $conn->prepare("INSERT INTO asistencias (alumno_id, clase_id, estado) VALUES (?, ?, 'presente') ON DUPLICATE KEY UPDATE estado='presente', hora_registro=CURRENT_TIMESTAMP");
        $stmt->bind_param('ii', $usuario['id'], $qr['clase_id']);
        $stmt->execute();
        jsonResponse(['message' => 'Asistencia registrada'], 201);
    }

    if (($parts[0] ?? '') === 'reportes' && ($parts[1] ?? '') === 'global') {
        requireRole($usuario, 'administrador');
        jsonResponse(rows($conn->query("SELECT c.id, c.nombre, COUNT(DISTINCT ca.alumno_id) AS alumnos, COUNT(DISTINCT cl.id) AS clases, ROUND(IF(COUNT(a.id)=0,0,AVG(CASE WHEN a.estado='presente' THEN 100 ELSE 0 END)),2) AS asistencia_promedio FROM cursos c LEFT JOIN curso_alumno ca ON ca.curso_id=c.id LEFT JOIN clases cl ON cl.curso_id=c.id LEFT JOIN asistencias a ON a.clase_id=cl.id GROUP BY c.id, c.nombre")));
    }

    // ===== MODULO CARRERAS =====
    if ($path === 'carreras/resumen' && $method === 'GET') {
        requireRole($usuario, 'administrador');
        $rol = 'alumno';
        $stmt = $conn->prepare("SELECT c.id, c.nombre, c.descripcion, c.activo, COUNT(u.id) AS cantidad_alumnos FROM carreras c LEFT JOIN usuarios u ON u.carrera_id = c.id AND u.rol = ? GROUP BY c.id, c.nombre, c.descripcion, c.activo ORDER BY c.nombre");
        $stmt->bind_param('s', $rol);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    // ===== MODULO CARRERAS =====
    if ($path === 'carreras' && $method === 'GET') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('SELECT id, nombre, descripcion, activo FROM carreras ORDER BY nombre');
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    // ===== MODULO CARRERAS =====
    if ($path === 'carreras' && $method === 'POST') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('INSERT INTO carreras (nombre, descripcion) VALUES (?, ?)');
        $stmt->bind_param('ss', $body['nombre'], $body['descripcion']);
        $stmt->execute();
        jsonResponse(['id' => $stmt->insert_id, 'nombre' => $body['nombre'], 'descripcion' => $body['descripcion'], 'activo' => 1], 201);
    }

    // ===== MODULO CARRERAS =====
    if (($parts[0] ?? '') === 'carreras' && ($parts[2] ?? '') === 'asignar-profesor' && $method === 'POST') {
        requireRole($usuario, 'administrador');
        $stmt = $conn->prepare('INSERT IGNORE INTO carrera_profesor (carrera_id, profesor_id) VALUES (?, ?)');
        $stmt->bind_param('ii', $parts[1], $body['profesor_id']);
        $stmt->execute();

        $stmt = $conn->prepare('INSERT IGNORE INTO curso_profesor (curso_id, profesor_id) SELECT id, ? FROM cursos WHERE carrera_id = ?');
        $stmt->bind_param('ii', $body['profesor_id'], $parts[1]);
        $stmt->execute();
        jsonResponse([
            'message' => 'Profesor asignado a los cursos de la carrera',
            'cursos_asignados' => $stmt->affected_rows
        ], 201);
    }

    if (($parts[0] ?? '') === 'reportes' && ($parts[1] ?? '') === 'curso') {
        requireRole($usuario, 'profesor', 'administrador');
        $stmt = $conn->prepare("SELECT u.id, u.nombre, COUNT(DISTINCT cl.id) AS total_clases, SUM(CASE WHEN a.estado='presente' THEN 1 ELSE 0 END) AS presentes, ROUND(IF(COUNT(DISTINCT cl.id)=0,0,(SUM(CASE WHEN a.estado='presente' THEN 1 ELSE 0 END)/COUNT(DISTINCT cl.id))*100),2) AS porcentaje FROM curso_alumno ca INNER JOIN usuarios u ON ca.alumno_id=u.id LEFT JOIN clases cl ON cl.curso_id=ca.curso_id LEFT JOIN asistencias a ON a.clase_id=cl.id AND a.alumno_id=u.id WHERE ca.curso_id=? GROUP BY u.id,u.nombre");
        $stmt->bind_param('i', $parts[2]);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'alumno/mi-qr') {
        requireRole($usuario, 'alumno');
        $rol = 'alumno';
        $stmt = $conn->prepare('SELECT id, nombre, qr_code FROM usuarios WHERE id = ? AND rol = ?');
        $stmt->bind_param('is', $usuario['id'], $rol);
        $stmt->execute();
        $alumno = one($stmt->get_result());
        if (!$alumno) jsonResponse(['error' => 'Alumno no encontrado'], 404);
        $qrCode = $alumno['qr_code'] ?? '';
        if ($qrCode === '') {
            $payload = json_encode(['alumno_id' => (int)$alumno['id'], 'nombre' => $alumno['nombre']], JSON_UNESCAPED_UNICODE);
            $qrCode = 'https://api.qrserver.com/v1/create-qr-code/?size=260x260&data=' . urlencode($payload);
            $stmt = $conn->prepare('UPDATE usuarios SET qr_code = ? WHERE id = ?');
            $stmt->bind_param('si', $qrCode, $alumno['id']);
            $stmt->execute();
        }
        jsonResponse(['qr_code' => $qrCode]);
    }

    if ($path === 'alumno/cursos') {
        requireRole($usuario, 'alumno');
        $stmt = $conn->prepare("SELECT c.id,c.nombre,c.descripcion,GROUP_CONCAT(p.nombre SEPARATOR ', ') AS profesores FROM curso_alumno ca INNER JOIN cursos c ON ca.curso_id=c.id LEFT JOIN curso_profesor cp ON cp.curso_id=c.id LEFT JOIN usuarios p ON p.id=cp.profesor_id WHERE ca.alumno_id=? GROUP BY c.id,c.nombre,c.descripcion");
        $stmt->bind_param('i', $usuario['id']);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'alumno/horarios') {
        requireRole($usuario, 'alumno');
        $stmt = $conn->prepare('SELECT c.nombre AS curso, h.dia, h.hora_inicio, h.hora_fin, h.aula FROM curso_alumno ca INNER JOIN cursos c ON ca.curso_id=c.id INNER JOIN horarios h ON h.curso_id=c.id WHERE ca.alumno_id=?');
        $stmt->bind_param('i', $usuario['id']);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'alumno/asistencias') {
        requireRole($usuario, 'alumno');
        $stmt = $conn->prepare("SELECT c.nombre AS curso, cl.fecha, cl.hora_inicio, COALESCE(a.estado,'ausente') AS estado, 0 AS porcentaje FROM curso_alumno ca INNER JOIN cursos c ON ca.curso_id=c.id LEFT JOIN clases cl ON cl.curso_id=c.id LEFT JOIN asistencias a ON a.clase_id=cl.id AND a.alumno_id=ca.alumno_id WHERE ca.alumno_id=? ORDER BY cl.fecha DESC");
        $stmt->bind_param('i', $usuario['id']);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'alumno/notas') {
        requireRole($usuario, 'alumno');
        $stmt = $conn->prepare('SELECT c.nombre AS curso, n.nota, n.descripcion, n.fecha FROM notas n INNER JOIN cursos c ON n.curso_id=c.id WHERE n.alumno_id=? ORDER BY n.fecha DESC');
        $stmt->bind_param('i', $usuario['id']);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if (($parts[0] ?? '') === 'notas' && ($parts[1] ?? '') === 'curso') {
        requireRole($usuario, 'profesor');
        $stmt = $conn->prepare('SELECT n.id,n.alumno_id,u.nombre AS alumno,n.curso_id,n.nota,n.descripcion,n.fecha FROM notas n INNER JOIN usuarios u ON n.alumno_id=u.id WHERE n.curso_id=? ORDER BY u.nombre');
        $stmt->bind_param('i', $parts[2]);
        $stmt->execute();
        jsonResponse(rows($stmt->get_result()));
    }

    if ($path === 'notas' && $method === 'POST') {
        requireRole($usuario, 'profesor');
        $stmt = $conn->prepare('INSERT INTO notas (alumno_id, curso_id, nota, descripcion) VALUES (?, ?, ?, ?)');
        $stmt->bind_param('iids', $body['alumno_id'], $body['curso_id'], $body['nota'], $body['descripcion']);
        $stmt->execute();
        jsonResponse(['id' => $stmt->insert_id], 201);
    }

    if (($parts[0] ?? '') === 'notas' && $method === 'PUT') {
        requireRole($usuario, 'profesor');
        $stmt = $conn->prepare('UPDATE notas SET nota=?, descripcion=? WHERE id=?');
        $stmt->bind_param('dsi', $body['nota'], $body['descripcion'], $parts[1]);
        $stmt->execute();
        jsonResponse(['message' => 'Nota actualizada']);
    }

    if (($parts[0] ?? '') === 'notas' && $method === 'DELETE') {
        requireRole($usuario, 'profesor');
        $stmt = $conn->prepare('DELETE FROM notas WHERE id=?');
        $stmt->bind_param('i', $parts[1]);
        $stmt->execute();
        jsonResponse(['message' => 'Nota eliminada']);
    }

    jsonResponse(['error' => 'Ruta no encontrada: ' . $path], 404);
} catch (Throwable $err) {
    jsonResponse(['error' => $err->getMessage()], 500);
}
?>
