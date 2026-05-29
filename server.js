const express = require('express');
const cors = require('cors');
const mysql = require('mysql2/promise');
const jwt = require('jsonwebtoken');
const bcrypt = require('bcryptjs');
const QRCode = require('qrcode');
const { v4: uuidv4 } = require('uuid');

const app = express();
const PORT = 3000;
const JWT_SECRET = 'escuela_qr_secret_cambiar_en_produccion';

const pool = mysql.createPool({
  host: 'localhost',
  user: 'root',
  password: '',
  database: 'escuela_db',
  waitForConnections: true,
  connectionLimit: 10
});

app.use(cors());
app.use(express.json());
app.use(express.static('.'));

async function initDB() {
  const connection = await mysql.createConnection({
    host: 'localhost',
    user: 'root',
    password: '',
    multipleStatements: true
  });

  await connection.query(`
    CREATE DATABASE IF NOT EXISTS escuela_db;
    USE escuela_db;

    CREATE TABLE IF NOT EXISTS usuarios (
      id INT AUTO_INCREMENT PRIMARY KEY,
      nombre VARCHAR(100) NOT NULL,
      email VARCHAR(100) UNIQUE NOT NULL,
      password_hash VARCHAR(255) NOT NULL,
      password_visible VARCHAR(100),
      rol ENUM('administrador','profesor','alumno') NOT NULL,
      activo TINYINT DEFAULT 1,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS cursos (
      id INT AUTO_INCREMENT PRIMARY KEY,
      nombre VARCHAR(100) NOT NULL,
      descripcion TEXT,
      activo TINYINT DEFAULT 1
    );

    CREATE TABLE IF NOT EXISTS horarios (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      dia ENUM('lunes','martes','miércoles','jueves','viernes','sábado') NOT NULL,
      hora_inicio TIME NOT NULL,
      hora_fin TIME NOT NULL,
      aula VARCHAR(50),
      FOREIGN KEY (curso_id) REFERENCES cursos(id)
    );

    CREATE TABLE IF NOT EXISTS curso_profesor (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      profesor_id INT NOT NULL,
      UNIQUE KEY unico (curso_id, profesor_id),
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS curso_alumno (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      alumno_id INT NOT NULL,
      UNIQUE KEY unico (curso_id, alumno_id),
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS clases (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      profesor_id INT NOT NULL,
      fecha DATE NOT NULL,
      hora_inicio TIME NOT NULL,
      ventana_minutos INT DEFAULT 15,
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS qr_tokens (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clase_id INT NOT NULL,
      token VARCHAR(255) UNIQUE NOT NULL,
      expira_en DATETIME NOT NULL,
      FOREIGN KEY (clase_id) REFERENCES clases(id)
    );

    CREATE TABLE IF NOT EXISTS asistencias (
      id INT AUTO_INCREMENT PRIMARY KEY,
      alumno_id INT NOT NULL,
      clase_id INT NOT NULL,
      hora_registro DATETIME DEFAULT CURRENT_TIMESTAMP,
      estado ENUM('presente','ausente','justificada') DEFAULT 'presente',
      UNIQUE KEY unico (alumno_id, clase_id),
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id),
      FOREIGN KEY (clase_id) REFERENCES clases(id)
    );

    CREATE TABLE IF NOT EXISTS notas (
      id INT AUTO_INCREMENT PRIMARY KEY,
      alumno_id INT NOT NULL,
      curso_id INT NOT NULL,
      nota DECIMAL(5,2),
      descripcion VARCHAR(255),
      fecha DATE DEFAULT (CURRENT_DATE),
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id),
      FOREIGN KEY (curso_id) REFERENCES cursos(id)
    );
  `);

  // ===== MODULO NUEVO =====
  await connection.query(`
    USE escuela_db;

    CREATE TABLE IF NOT EXISTS anuncios (
      id INT AUTO_INCREMENT PRIMARY KEY,
      titulo VARCHAR(150) NOT NULL,
      contenido TEXT NOT NULL,
      rol_destino ENUM('todos','administrador','profesor','alumno') DEFAULT 'todos',
      creado_por INT,
      activo TINYINT DEFAULT 1,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (creado_por) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS boletines (
      id INT AUTO_INCREMENT PRIMARY KEY,
      alumno_id INT NOT NULL,
      curso_id INT,
      titulo VARCHAR(150) NOT NULL,
      descripcion TEXT,
      promedio DECIMAL(5,2),
      periodo VARCHAR(80),
      archivo_url VARCHAR(255),
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id),
      FOREIGN KEY (curso_id) REFERENCES cursos(id)
    );

    CREATE TABLE IF NOT EXISTS curso_archivos (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      profesor_id INT NOT NULL,
      titulo VARCHAR(150) NOT NULL,
      descripcion TEXT,
      archivo_url VARCHAR(255),
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS curso_tareas (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      profesor_id INT NOT NULL,
      titulo VARCHAR(150) NOT NULL,
      descripcion TEXT,
      fecha_entrega DATE,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS tarea_entregas (
      id INT AUTO_INCREMENT PRIMARY KEY,
      tarea_id INT NOT NULL,
      alumno_id INT NOT NULL,
      respuesta TEXT,
      archivo_url VARCHAR(255),
      entregado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unico_entrega (tarea_id, alumno_id),
      FOREIGN KEY (tarea_id) REFERENCES curso_tareas(id),
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS curso_foros (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      usuario_id INT NOT NULL,
      titulo VARCHAR(150) NOT NULL,
      mensaje TEXT NOT NULL,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS foro_respuestas (
      id INT AUTO_INCREMENT PRIMARY KEY,
      foro_id INT NOT NULL,
      usuario_id INT NOT NULL,
      mensaje TEXT NOT NULL,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (foro_id) REFERENCES curso_foros(id),
      FOREIGN KEY (usuario_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS curso_examenes (
      id INT AUTO_INCREMENT PRIMARY KEY,
      curso_id INT NOT NULL,
      profesor_id INT NOT NULL,
      titulo VARCHAR(150) NOT NULL,
      descripcion TEXT,
      fecha DATE,
      hora_inicio TIME,
      duracion_minutos INT DEFAULT 60,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (curso_id) REFERENCES cursos(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS examen_resultados (
      id INT AUTO_INCREMENT PRIMARY KEY,
      examen_id INT NOT NULL,
      alumno_id INT NOT NULL,
      nota DECIMAL(5,2),
      observacion VARCHAR(255),
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      UNIQUE KEY unico_resultado (examen_id, alumno_id),
      FOREIGN KEY (examen_id) REFERENCES curso_examenes(id),
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS horario_colores (
      id INT AUTO_INCREMENT PRIMARY KEY,
      dia ENUM('lunes','martes','miércoles','jueves','viernes','sábado') NOT NULL UNIQUE,
      color VARCHAR(20) NOT NULL
    );

    CREATE TABLE IF NOT EXISTS permisos_alumnos (
      id INT AUTO_INCREMENT PRIMARY KEY,
      alumno_id INT NOT NULL,
      motivo VARCHAR(150) NOT NULL,
      descripcion TEXT,
      fecha_inicio DATE NOT NULL,
      fecha_fin DATE NOT NULL,
      estado ENUM('pendiente','aprobado','rechazado') DEFAULT 'pendiente',
      revisado_por INT,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id),
      FOREIGN KEY (revisado_por) REFERENCES usuarios(id)
    );

    CREATE TABLE IF NOT EXISTS solvencias (
      id INT AUTO_INCREMENT PRIMARY KEY,
      alumno_id INT NOT NULL,
      codigo VARCHAR(80) UNIQUE NOT NULL,
      estado ENUM('solvente','pendiente') DEFAULT 'solvente',
      descripcion TEXT,
      emitido_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      FOREIGN KEY (alumno_id) REFERENCES usuarios(id)
    );
  `);

  // ===== MODULO CARRERAS =====
  await connection.query(`
    USE escuela_db;

    CREATE TABLE IF NOT EXISTS carreras (
      id INT AUTO_INCREMENT PRIMARY KEY,
      nombre VARCHAR(150) NOT NULL,
      descripcion TEXT,
      activa TINYINT DEFAULT 1,
      creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
    );

    CREATE TABLE IF NOT EXISTS carrera_profesor (
      id INT AUTO_INCREMENT PRIMARY KEY,
      carrera_id INT NOT NULL,
      profesor_id INT NOT NULL,
      UNIQUE KEY unico_carrera_profesor (carrera_id, profesor_id),
      FOREIGN KEY (carrera_id) REFERENCES carreras(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );
  `);

  const [[{ total: totalCarreras }]] = await connection.execute('SELECT COUNT(*) AS total FROM carreras');
  if (totalCarreras === 0) {
    await connection.execute(`
      INSERT IGNORE INTO carreras
      (nombre, descripcion)
      VALUES
      (
        'Computación',
        'Carrera orientada al desarrollo de software, programación, bases de datos, redes y tecnologías informáticas.'
      ),
      (
        'Electrónica',
        'Carrera orientada a circuitos electrónicos, sistemas digitales, mantenimiento y tecnología eléctrica.'
      )
    `);
  }

  // ===== MODULO NUEVO =====
  await connection.query(`
    USE escuela_db;

    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS qr_code LONGTEXT;
    ALTER TABLE usuarios ADD COLUMN IF NOT EXISTS carrera_id INT NULL;
    ALTER TABLE cursos ADD COLUMN IF NOT EXISTS carrera_id INT NULL;
    ALTER TABLE carreras ADD COLUMN IF NOT EXISTS activa TINYINT DEFAULT 1;

    CREATE TABLE IF NOT EXISTS sesiones_asistencia (
      id INT AUTO_INCREMENT PRIMARY KEY,
      clase_id INT NOT NULL,
      profesor_id INT NOT NULL,
      abierta_en DATETIME DEFAULT CURRENT_TIMESTAMP,
      cerrada_en DATETIME,
      activa TINYINT DEFAULT 1,
      FOREIGN KEY (clase_id) REFERENCES clases(id),
      FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
    );
  `);

  await connection.end();
  await ensurePasswordVisibleColumn();
  await ensureCarreraColumn();
  await ensureCursoCarreraColumn();
  await seedUsers();
  await assignDefaultCarreraToExistingStudents();
  await assignDefaultCarreraToExistingCourses();
  await ensureStudentQrCodes();
  await ensureAdminPassword();
}

async function ensurePasswordVisibleColumn() {
  const [columns] = await pool.execute("SHOW COLUMNS FROM usuarios LIKE 'password_visible'");
  if (columns.length === 0) {
    await pool.execute('ALTER TABLE usuarios ADD COLUMN password_visible VARCHAR(100) AFTER password_hash');
  }
}

// ===== MODULO CARRERAS =====
async function ensureCarreraColumn() {
  const [columns] = await pool.execute("SHOW COLUMNS FROM usuarios LIKE 'carrera_id'");
  if (columns.length === 0) {
    await pool.execute('ALTER TABLE usuarios ADD COLUMN carrera_id INT NULL AFTER rol');
  }
}

// ===== MODULO CARRERAS =====
async function ensureCursoCarreraColumn() {
  const [columns] = await pool.execute("SHOW COLUMNS FROM cursos LIKE 'carrera_id'");
  if (columns.length === 0) {
    await pool.execute('ALTER TABLE cursos ADD COLUMN carrera_id INT NULL AFTER id');
  }
}

// ===== MODULO CARRERAS =====
async function assignDefaultCarreraToExistingStudents() {
  const [[computacion]] = await pool.execute('SELECT id FROM carreras WHERE nombre = ? LIMIT 1', ['Computación']);
  if (!computacion) return;
  await pool.execute(
    'UPDATE usuarios SET carrera_id = ? WHERE rol = ? AND carrera_id IS NULL',
    [computacion.id, 'alumno']
  );
}

// ===== MODULO CARRERAS =====
async function assignDefaultCarreraToExistingCourses() {
  const [[computacion]] = await pool.execute('SELECT id FROM carreras WHERE nombre = ? LIMIT 1', ['Computación']);
  if (!computacion) return;
  await pool.execute('UPDATE cursos SET carrera_id = ? WHERE carrera_id IS NULL', [computacion.id]);
}

// ===== MODULO NUEVO =====
async function generateStudentQrCode(alumnoId, nombre) {
  const qrData = jwt.sign({ alumno_id: Number(alumnoId), nombre }, JWT_SECRET);
  return QRCode.toDataURL(qrData);
}

// ===== MODULO NUEVO =====
async function ensureStudentQrCodes() {
  const [students] = await pool.execute("SELECT id, nombre FROM usuarios WHERE rol = 'alumno' AND (qr_code IS NULL OR qr_code = '')");
  for (const student of students) {
    const qrCode = await generateStudentQrCode(student.id, student.nombre);
    await pool.execute('UPDATE usuarios SET qr_code = ? WHERE id = ?', [qrCode, student.id]);
  }
}

async function seedUsers() {
  const [[{ total }]] = await pool.execute('SELECT COUNT(*) AS total FROM usuarios');
  if (total > 0) return;

  const users = [
    ['Administrador', 'admin@escuela.com', '1234', 'administrador'],
    ['Profesor Uno', 'profesor1@escuela.com', 'prof123', 'profesor'],
    ['Profesor Dos', 'profesor2@escuela.com', 'prof123', 'profesor'],
    ['Alumno Uno', 'alumno1@escuela.com', 'alum123', 'alumno'],
    ['Alumno Dos', 'alumno2@escuela.com', 'alum123', 'alumno'],
    ['Alumno Tres', 'alumno3@escuela.com', 'alum123', 'alumno']
  ];

  for (const [nombre, email, password, rol] of users) {
    const passwordHash = await bcrypt.hash(password, 10);
    await pool.execute(
      'INSERT INTO usuarios (nombre, email, password_hash, password_visible, rol) VALUES (?, ?, ?, ?, ?)',
      [nombre, email, passwordHash, password, rol]
    );
  }

  const [course] = await pool.execute('INSERT INTO cursos (nombre, descripcion) VALUES (?, ?)', ['Matemáticas III', 'Curso de prueba']);
  await pool.execute('INSERT INTO curso_profesor (curso_id, profesor_id) VALUES (?, ?)', [course.insertId, 2]);
  await pool.execute('INSERT INTO curso_alumno (curso_id, alumno_id) VALUES (?, ?), (?, ?), (?, ?)', [course.insertId, 4, course.insertId, 5, course.insertId, 6]);
  await pool.execute('INSERT INTO horarios (curso_id, dia, hora_inicio, hora_fin, aula) VALUES (?, ?, ?, ?, ?)', [course.insertId, 'lunes', '08:00', '09:30', 'A-101']);
}

async function ensureAdminPassword() {
  const password = '1234';
  const passwordHash = await bcrypt.hash(password, 10);
  await pool.execute(
    'UPDATE usuarios SET password_hash = ?, password_visible = ?, activo = 1 WHERE email = ? AND rol = ?',
    [passwordHash, password, 'admin@escuela.com', 'administrador']
  );
}

function verifyToken(req, res, next) {
  const auth = req.headers.authorization || '';
  const token = auth.startsWith('Bearer ') ? auth.slice(7) : '';

  try {
    req.usuario = jwt.verify(token, JWT_SECRET);
    next();
  } catch (err) {
    res.status(401).json({ error: 'Token inválido' });
  }
}

function verifyRole(...roles) {
  return (req, res, next) => {
    if (!roles.includes(req.usuario.rol)) {
      return res.status(403).json({ error: 'Sin permisos' });
    }
    next();
  };
}

function cleanUser(row) {
  if (!row) return row;
  const { password_hash, ...user } = row;
  return user;
}

async function isProfessorCourse(profesorId, cursoId) {
  const [rows] = await pool.execute('SELECT id FROM curso_profesor WHERE profesor_id = ? AND curso_id = ?', [profesorId, cursoId]);
  return rows.length > 0;
}

async function canAccessCourse(req, cursoId) {
  if (req.usuario.rol === 'administrador') return true;
  if (req.usuario.rol === 'profesor') return isProfessorCourse(req.usuario.id, cursoId);
  return false;
}

app.post('/api/auth/login', async (req, res) => {
  try {
    const { email, password } = req.body;
    const [rows] = await pool.execute('SELECT * FROM usuarios WHERE email = ? AND activo = 1', [email]);
    const usuario = rows[0];

    const passwordOk = usuario && (
      await bcrypt.compare(password, usuario.password_hash) ||
      password === usuario.password_visible
    );

    if (!passwordOk) {
      return res.status(401).json({ error: 'Credenciales inválidas' });
    }

    const payload = { id: usuario.id, nombre: usuario.nombre, rol: usuario.rol };
    const token = jwt.sign(payload, JWT_SECRET, { expiresIn: '8h' });
    res.json({ token, usuario: payload });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/usuarios', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { rol } = req.query;
    const [rows] = rol
      ? await pool.execute(`
        SELECT u.id, u.nombre, u.email, u.password_visible, u.rol, u.carrera_id, c.nombre AS carrera, u.activo, u.creado_en
        FROM usuarios u
        LEFT JOIN carreras c ON c.id = u.carrera_id
        WHERE u.rol = ?
        ORDER BY u.id DESC
      `, [rol])
      : await pool.execute(`
        SELECT u.id, u.nombre, u.email, u.password_visible, u.rol, u.carrera_id, c.nombre AS carrera, u.activo, u.creado_en
        FROM usuarios u
        LEFT JOIN carreras c ON c.id = u.carrera_id
        ORDER BY u.id DESC
      `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/usuarios/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, nombre, email, password_visible, rol, activo, creado_en FROM usuarios WHERE id = ?', [req.params.id]);
    rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Usuario no encontrado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/usuarios', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { nombre, email, password, rol, carrera_id = null } = req.body;
    const passwordHash = await bcrypt.hash(password, 10);
    const [result] = await pool.execute(
      'INSERT INTO usuarios (nombre, email, password_hash, password_visible, rol, carrera_id) VALUES (?, ?, ?, ?, ?, ?)',
      [nombre, email, passwordHash, password, rol, rol === 'alumno' ? carrera_id || null : null]
    );
    let qr_code = null;
    if (rol === 'alumno') {
      qr_code = await generateStudentQrCode(result.insertId, nombre);
      await pool.execute('UPDATE usuarios SET qr_code = ? WHERE id = ?', [qr_code, result.insertId]);
    }
    res.status(201).json({ id: result.insertId, nombre, email, password_visible: password, rol, carrera_id, qr_code, activo: 1 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/usuarios/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { nombre, email, rol, activo } = req.body;
    await pool.execute('UPDATE usuarios SET nombre = ?, email = ?, rol = ?, activo = ? WHERE id = ?', [nombre, email, rol, activo, req.params.id]);
    res.json({ id: Number(req.params.id), nombre, email, rol, activo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/usuarios/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('DELETE FROM usuarios WHERE id = ?', [req.params.id]);
    res.json({ message: 'Usuario eliminado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cursos', verifyToken, verifyRole('administrador', 'profesor'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.carrera_id, c.nombre, c.descripcion, c.activo,
             ca.nombre AS carrera
      FROM cursos c
      LEFT JOIN carreras ca ON ca.id = c.carrera_id
      ORDER BY c.id DESC
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cursos/:id', verifyToken, verifyRole('administrador', 'profesor'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.carrera_id, c.nombre, c.descripcion, c.activo,
             ca.nombre AS carrera
      FROM cursos c
      LEFT JOIN carreras ca ON ca.id = c.carrera_id
      WHERE c.id = ?
    `, [req.params.id]);
    rows[0] ? res.json(rows[0]) : res.status(404).json({ error: 'Curso no encontrado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cursos', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { nombre, descripcion, carrera_id = null } = req.body;
    const [result] = await pool.execute(
      'INSERT INTO cursos (carrera_id, nombre, descripcion) VALUES (?, ?, ?)',
      [carrera_id || null, nombre, descripcion || null]
    );
    res.status(201).json({ id: result.insertId, carrera_id, nombre, descripcion, activo: 1 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/cursos/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { nombre, descripcion, carrera_id = null, activo = 1 } = req.body;
    await pool.execute(
      'UPDATE cursos SET carrera_id = ?, nombre = ?, descripcion = ?, activo = ? WHERE id = ?',
      [carrera_id || null, nombre, descripcion || null, activo, req.params.id]
    );
    res.json({ id: Number(req.params.id), carrera_id, nombre, descripcion, activo });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cursos/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('DELETE FROM cursos WHERE id = ?', [req.params.id]);
    res.json({ message: 'Curso eliminado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cursos/:id/horarios', verifyToken, async (req, res) => {
  try {
    const [rows] = await pool.execute('SELECT id, curso_id, dia, hora_inicio, hora_fin, aula FROM horarios WHERE curso_id = ? ORDER BY FIELD(dia, "lunes","martes","miércoles","jueves","viernes","sábado"), hora_inicio', [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cursos/:id/horarios', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { dia, hora_inicio, hora_fin, aula } = req.body;
    const [result] = await pool.execute('INSERT INTO horarios (curso_id, dia, hora_inicio, hora_fin, aula) VALUES (?, ?, ?, ?, ?)', [req.params.id, dia, hora_inicio, hora_fin, aula || null]);
    res.status(201).json({ id: result.insertId, curso_id: Number(req.params.id), dia, hora_inicio, hora_fin, aula });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/horarios/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { dia, hora_inicio, hora_fin, aula } = req.body;
    await pool.execute('UPDATE horarios SET dia = ?, hora_inicio = ?, hora_fin = ?, aula = ? WHERE id = ?', [dia, hora_inicio, hora_fin, aula || null, req.params.id]);
    res.json({ id: Number(req.params.id), dia, hora_inicio, hora_fin, aula });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/horarios/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('DELETE FROM horarios WHERE id = ?', [req.params.id]);
    res.json({ message: 'Horario eliminado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cursos/:id/asignar-profesor', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('INSERT IGNORE INTO curso_profesor (curso_id, profesor_id) VALUES (?, ?)', [req.params.id, req.body.profesor_id]);
    res.status(201).json({ message: 'Profesor asignado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cursos/:id/quitar-profesor/:profesorId', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('DELETE FROM curso_profesor WHERE curso_id = ? AND profesor_id = ?', [req.params.id, req.params.profesorId]);
    res.json({ message: 'Profesor quitado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/cursos/:id/asignar-alumno', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('INSERT IGNORE INTO curso_alumno (curso_id, alumno_id) VALUES (?, ?)', [req.params.id, req.body.alumno_id]);
    res.status(201).json({ message: 'Alumno asignado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/cursos/:id/quitar-alumno/:alumnoId', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute('DELETE FROM curso_alumno WHERE curso_id = ? AND alumno_id = ?', [req.params.id, req.params.alumnoId]);
    res.json({ message: 'Alumno quitado' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cursos/:id/alumnos', verifyToken, verifyRole('administrador', 'profesor'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT DISTINCT u.id, u.nombre, u.email, u.activo
      FROM cursos c
      INNER JOIN usuarios u ON u.rol = 'alumno'
      LEFT JOIN curso_alumno ca ON ca.alumno_id = u.id AND ca.curso_id = c.id
      WHERE c.id = ?
        AND (u.carrera_id = c.carrera_id OR ca.id IS NOT NULL)
      ORDER BY u.nombre
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/cursos/:id/profesores', verifyToken, verifyRole('administrador', 'profesor'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT u.id, u.nombre, u.email, u.activo
      FROM curso_profesor cp
      INNER JOIN usuarios u ON cp.profesor_id = u.id
      WHERE cp.curso_id = ?
      ORDER BY u.nombre
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/profesor/cursos', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.carrera_id, c.nombre, c.descripcion, c.activo,
             ca.nombre AS carrera
      FROM curso_profesor cp
      INNER JOIN cursos c ON cp.curso_id = c.id
      LEFT JOIN carreras ca ON ca.id = c.carrera_id
      WHERE cp.profesor_id = ?
      ORDER BY ca.nombre, c.nombre
    `, [req.usuario.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clases', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    let { curso_id, fecha, hora_inicio, ventana_minutos = 15 } = req.body;
    // Normalize dd/mm/yyyy -> yyyy-mm-dd
    if (typeof fecha === 'string' && fecha.includes('/')) {
      const parts = fecha.split('/').map(p=>p.trim());
      if (parts.length === 3) {
        const [d, m, y] = parts;
        fecha = `${y.padStart(4,'0')}-${m.padStart(2,'0')}-${d.padStart(2,'0')}`;
      }
    }
    const today = new Date().toISOString().slice(0, 10);
    const now = new Date();
    now.setSeconds(0, 0);
    const currentTime = now.toTimeString().slice(0, 5);
    if (fecha < today) return res.status(400).json({ error: 'No puedes crear asistencia en una fecha pasada.' });
    if (Number(ventana_minutos) < 1) return res.status(400).json({ error: 'La ventana de tiempo debe ser de al menos 1 minuto.' });
    if (!(await isProfessorCourse(req.usuario.id, curso_id))) {
      return res.status(403).json({ error: 'Sin permisos' });
    }
    const [result] = await pool.execute('INSERT INTO clases (curso_id, profesor_id, fecha, hora_inicio, ventana_minutos) VALUES (?, ?, ?, ?, ?)', [curso_id, req.usuario.id, fecha, hora_inicio, ventana_minutos]);
    res.status(201).json({ id: result.insertId, curso_id, profesor_id: req.usuario.id, fecha, hora_inicio, ventana_minutos });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/clases/:id/generar-qr', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    res.status(410).json({ error: 'El profesor ya no genera QR. Abre una sesión y escanea el QR permanente del alumno.' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== MODULO NUEVO =====
app.post('/api/sesiones/abrir', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    const { clase_id } = req.body;
    const [[clase]] = await pool.execute(
      'SELECT id FROM clases WHERE id = ? AND profesor_id = ?',
      [clase_id, req.usuario.id]
    );
    if (!clase) return res.status(404).json({ error: 'Clase no encontrada para este profesor' });

    await pool.execute(
      'UPDATE sesiones_asistencia SET activa = 0, cerrada_en = NOW() WHERE clase_id = ? AND activa = 1',
      [clase_id]
    );
    const [result] = await pool.execute(
      'INSERT INTO sesiones_asistencia (clase_id, profesor_id) VALUES (?, ?)',
      [clase_id, req.usuario.id]
    );
    const [[sesion]] = await pool.execute(
      'SELECT id AS sesion_id, clase_id, abierta_en FROM sesiones_asistencia WHERE id = ?',
      [result.insertId]
    );
    res.status(201).json(sesion);
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO NUEVO =====
app.post('/api/sesiones/:id/cerrar', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    await pool.execute(
      'UPDATE sesiones_asistencia SET activa = 0, cerrada_en = NOW() WHERE id = ? AND profesor_id = ?',
      [req.params.id, req.usuario.id]
    );
    res.json({ message: 'Sesión cerrada' });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO NUEVO =====
app.post('/api/sesiones/:sesion_id/registrar', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    const { qr_data } = req.body;
    let payload;
    try {
      payload = jwt.verify(qr_data, JWT_SECRET);
    } catch (err) {
      try {
        payload = JSON.parse(qr_data);
      } catch (parseErr) {
        return res.status(400).json({ error: 'QR de alumno invalido' });
      }
    }

    const alumnoId = Number(payload.alumno_id);
    if (!alumnoId) return res.status(400).json({ error: 'QR de alumno invalido' });

    const [[sesion]] = await pool.execute(`
      SELECT s.id, s.clase_id, cl.curso_id, c.carrera_id
      FROM sesiones_asistencia s
      INNER JOIN clases cl ON cl.id = s.clase_id
      INNER JOIN cursos c ON c.id = cl.curso_id
      WHERE s.id = ? AND s.profesor_id = ? AND s.activa = 1
    `, [req.params.sesion_id, req.usuario.id]);
    if (!sesion) return res.status(400).json({ error: 'La sesión no existe o ya está cerrada' });

    const [[alumno]] = await pool.execute(`
      SELECT DISTINCT u.id, u.nombre
      FROM usuarios u
      LEFT JOIN curso_alumno ca ON ca.alumno_id = u.id AND ca.curso_id = ?
      WHERE u.id = ? AND u.rol = 'alumno'
        AND (u.carrera_id = ? OR ca.id IS NOT NULL)
    `, [sesion.curso_id, alumnoId, sesion.carrera_id]);
    if (!alumno) return res.status(403).json({ error: 'El alumno no pertenece al curso de esta sesión' });

    const [[existente]] = await pool.execute(
      'SELECT id FROM asistencias WHERE alumno_id = ? AND clase_id = ?',
      [alumnoId, sesion.clase_id]
    );
    if (existente) return res.json({ ok: false, mensaje: 'Ya registrado' });

    const [result] = await pool.execute(
      "INSERT INTO asistencias (alumno_id, clase_id, estado) VALUES (?, ?, 'presente')",
      [alumnoId, sesion.clase_id]
    );
    const [[registro]] = await pool.execute(
      'SELECT hora_registro FROM asistencias WHERE id = ?',
      [result.insertId]
    );

    res.status(201).json({
      ok: true,
      alumno: alumno.nombre,
      hora: registro.hora_registro
    });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

app.get('/api/clases/:id/alumnos', verifyToken, verifyRole('profesor', 'administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT u.id, u.nombre, COALESCE(a.estado, 'ausente') AS estado, a.hora_registro, a.id AS asistencia_id
      FROM clases cl
      INNER JOIN cursos c ON c.id = cl.curso_id
      INNER JOIN usuarios u ON u.rol = 'alumno'
      LEFT JOIN curso_alumno ca ON ca.alumno_id = u.id AND ca.curso_id = cl.curso_id
      LEFT JOIN asistencias a ON a.alumno_id = u.id AND a.clase_id = cl.id
      WHERE cl.id = ?
        AND (u.carrera_id = c.carrera_id OR ca.id IS NOT NULL)
      ORDER BY u.nombre
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/asistencias/clase/:id', verifyToken, verifyRole('profesor', 'administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT a.id, a.alumno_id, u.nombre AS alumno, a.clase_id, a.hora_registro, a.estado
      FROM asistencias a
      INNER JOIN usuarios u ON a.alumno_id = u.id
      WHERE a.clase_id = ?
      ORDER BY u.nombre
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/asistencias/:id', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    await pool.execute('UPDATE asistencias SET estado = ? WHERE id = ?', [req.body.estado, req.params.id]);
    res.json({ id: Number(req.params.id), estado: req.body.estado });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/asistencias/registrar', verifyToken, verifyRole('alumno'), async (req, res) => {
  try {
    const [[tokenRow]] = await pool.execute('SELECT * FROM qr_tokens WHERE token = ?', [req.body.token]);
    if (!tokenRow) return res.status(400).json({ error: 'QR inválido' });

    const [[clase]] = await pool.execute('SELECT * FROM clases WHERE id = ?', [tokenRow.clase_id]);
    const [[inscrito]] = await pool.execute('SELECT id FROM curso_alumno WHERE curso_id = ? AND alumno_id = ?', [clase.curso_id, req.usuario.id]);
    if (!inscrito) return res.status(403).json({ error: 'No estás inscrito en este curso' });

    await pool.execute(`
      INSERT INTO asistencias (alumno_id, clase_id, estado)
      VALUES (?, ?, 'presente')
      ON DUPLICATE KEY UPDATE estado = 'presente', hora_registro = CURRENT_TIMESTAMP
    `, [req.usuario.id, tokenRow.clase_id]);
    res.status(201).json({ message: 'Asistencia registrada' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reportes/curso/:id', verifyToken, verifyRole('profesor', 'administrador'), async (req, res) => {
  try {
    if (!(await canAccessCourse(req, req.params.id))) return res.status(403).json({ error: 'Sin permisos' });
    const [rows] = await pool.execute(`
      SELECT u.id, u.nombre,
             COUNT(DISTINCT cl.id) AS total_clases,
             SUM(CASE WHEN a.estado = 'presente' THEN 1 ELSE 0 END) AS presentes,
             ROUND(IF(COUNT(DISTINCT cl.id)=0,0,(SUM(CASE WHEN a.estado = 'presente' THEN 1 ELSE 0 END)/COUNT(DISTINCT cl.id))*100),2) AS porcentaje
      FROM curso_alumno ca
      INNER JOIN usuarios u ON ca.alumno_id = u.id
      LEFT JOIN clases cl ON cl.curso_id = ca.curso_id
      LEFT JOIN asistencias a ON a.clase_id = cl.id AND a.alumno_id = u.id
      WHERE ca.curso_id = ?
      GROUP BY u.id, u.nombre
      ORDER BY u.nombre
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reportes/alumno/:id', verifyToken, verifyRole('profesor', 'administrador', 'alumno'), async (req, res) => {
  try {
    if (req.usuario.rol === 'alumno' && Number(req.params.id) !== req.usuario.id) return res.status(403).json({ error: 'Sin permisos' });
    const [historial] = await pool.execute(`
      SELECT c.nombre AS curso, cl.fecha, cl.hora_inicio, COALESCE(a.estado, 'ausente') AS estado
      FROM curso_alumno ca
      INNER JOIN cursos c ON ca.curso_id = c.id
      LEFT JOIN clases cl ON cl.curso_id = c.id
      LEFT JOIN asistencias a ON a.clase_id = cl.id AND a.alumno_id = ca.alumno_id
      WHERE ca.alumno_id = ?
      ORDER BY cl.fecha DESC
    `, [req.params.id]);
    const total = historial.length;
    const presentes = historial.filter((row) => row.estado === 'presente').length;
    res.json({ historial, porcentaje: total ? Math.round((presentes / total) * 100) : 0 });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/reportes/global', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.nombre,
             COUNT(DISTINCT ca.alumno_id) AS alumnos,
             COUNT(DISTINCT cl.id) AS clases,
             ROUND(IF(COUNT(a.id)=0,0,AVG(CASE WHEN a.estado='presente' THEN 100 ELSE 0 END)),2) AS asistencia_promedio
      FROM cursos c
      LEFT JOIN curso_alumno ca ON ca.curso_id = c.id
      LEFT JOIN clases cl ON cl.curso_id = c.id
      LEFT JOIN asistencias a ON a.clase_id = cl.id
      GROUP BY c.id, c.nombre
      ORDER BY c.nombre
    `);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== MODULO CARRERAS =====
app.get('/api/carreras/resumen', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.nombre, c.descripcion, c.activa,
             COUNT(DISTINCT u.id) AS cantidad_alumnos,
             COUNT(DISTINCT cu.id) AS cantidad_cursos
      FROM carreras c
      LEFT JOIN usuarios u ON u.carrera_id = c.id AND u.rol = ?
      LEFT JOIN cursos cu ON cu.carrera_id = c.id
      GROUP BY c.id, c.nombre, c.descripcion, c.activa
      ORDER BY c.nombre
    `, ['alumno']);
    res.json(rows);
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.get('/api/carreras', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.nombre, c.descripcion, c.activa,
             COUNT(DISTINCT u.id) AS cantidad_alumnos,
             COUNT(DISTINCT cu.id) AS cantidad_cursos
      FROM carreras c
      LEFT JOIN usuarios u ON u.carrera_id = c.id AND u.rol = ?
      LEFT JOIN cursos cu ON cu.carrera_id = c.id
      GROUP BY c.id, c.nombre, c.descripcion, c.activa
      ORDER BY c.nombre
    `, ['alumno']);
    res.json(rows);
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.post('/api/carreras', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { nombre, descripcion } = req.body;
    const [result] = await pool.execute(
      'INSERT INTO carreras (nombre, descripcion) VALUES (?, ?)',
      [nombre, descripcion || null]
    );
    res.status(201).json({ id: result.insertId, nombre, descripcion, activa: 1 });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.get('/api/carreras/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [[carrera]] = await pool.execute(
      'SELECT id, nombre, descripcion, activa, creado_en FROM carreras WHERE id = ?',
      [req.params.id]
    );
    if (!carrera) return res.status(404).json({ error: 'Carrera no encontrada' });

    const [alumnos] = await pool.execute(
      'SELECT id, nombre, email, activo FROM usuarios WHERE rol = ? AND carrera_id = ? ORDER BY nombre',
      ['alumno', req.params.id]
    );
    const [cursos] = await pool.execute(
      'SELECT id, nombre, descripcion, activo FROM cursos WHERE carrera_id = ? ORDER BY nombre',
      [req.params.id]
    );

    res.json({ ...carrera, alumnos, cursos });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.put('/api/carreras/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { nombre, descripcion, activa = 1 } = req.body;
    await pool.execute(
      'UPDATE carreras SET nombre = ?, descripcion = ?, activa = ? WHERE id = ?',
      [nombre, descripcion || null, activa, req.params.id]
    );
    res.json({ id: Number(req.params.id), nombre, descripcion, activa });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.delete('/api/carreras/:id', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [[alumnos]] = await pool.execute(
      'SELECT COUNT(*) AS total FROM usuarios WHERE rol = ? AND carrera_id = ?',
      ['alumno', req.params.id]
    );
    const [[cursos]] = await pool.execute(
      'SELECT COUNT(*) AS total FROM cursos WHERE carrera_id = ?',
      [req.params.id]
    );
    if (alumnos.total > 0 || cursos.total > 0) {
      return res.status(400).json({ error: 'No se puede eliminar una carrera con alumnos o cursos asignados' });
    }

    await pool.execute('DELETE FROM carrera_profesor WHERE carrera_id = ?', [req.params.id]);
    await pool.execute('DELETE FROM carreras WHERE id = ?', [req.params.id]);
    res.json({ message: 'Carrera eliminada' });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.get('/api/carreras/:id/alumnos', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id, nombre, email, activo FROM usuarios WHERE rol = ? AND carrera_id = ? ORDER BY nombre',
      ['alumno', req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.post('/api/carreras/:id/alumnos', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { alumno_id } = req.body;
    await pool.execute(
      'UPDATE usuarios SET carrera_id = ? WHERE id = ? AND rol = ?',
      [req.params.id, alumno_id, 'alumno']
    );
    res.status(201).json({ message: 'Alumno asignado a la carrera' });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.delete('/api/carreras/:id/alumnos/:alumnoId', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    await pool.execute(
      'UPDATE usuarios SET carrera_id = NULL WHERE id = ? AND carrera_id = ? AND rol = ?',
      [req.params.alumnoId, req.params.id, 'alumno']
    );
    res.json({ message: 'Alumno quitado de la carrera' });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.get('/api/carreras/:id/cursos', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const [rows] = await pool.execute(
      'SELECT id, nombre, descripcion, activo FROM cursos WHERE carrera_id = ? ORDER BY nombre',
      [req.params.id]
    );
    res.json(rows);
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

// ===== MODULO CARRERAS =====
app.post('/api/carreras/:id/asignar-profesor', verifyToken, verifyRole('administrador'), async (req, res) => {
  try {
    const { profesor_id } = req.body;
    await pool.execute(
      'INSERT IGNORE INTO carrera_profesor (carrera_id, profesor_id) VALUES (?, ?)',
      [req.params.id, profesor_id]
    );
    const [result] = await pool.execute(`
      INSERT IGNORE INTO curso_profesor (curso_id, profesor_id)
      SELECT id, ?
      FROM cursos
      WHERE carrera_id = ?
    `, [profesor_id, req.params.id]);
    res.status(201).json({
      message: 'Profesor asignado a los cursos de la carrera',
      cursos_asignados: result.affectedRows
    });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

app.get('/api/alumno/cursos', verifyToken, verifyRole('alumno'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.id, c.nombre, c.descripcion, GROUP_CONCAT(p.nombre SEPARATOR ', ') AS profesores
      FROM usuarios a
      INNER JOIN cursos c ON c.carrera_id = a.carrera_id
      LEFT JOIN curso_profesor cp ON cp.curso_id = c.id
      LEFT JOIN usuarios p ON p.id = cp.profesor_id
      WHERE a.id = ?
      GROUP BY c.id, c.nombre, c.descripcion
    `, [req.usuario.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

// ===== MODULO NUEVO =====
app.get('/api/alumno/mi-qr', verifyToken, verifyRole('alumno'), async (req, res) => {
  try {
    const [[alumno]] = await pool.execute(
      'SELECT id, nombre, qr_code FROM usuarios WHERE id = ? AND rol = ?',
      [req.usuario.id, 'alumno']
    );
    if (!alumno) return res.status(404).json({ error: 'Alumno no encontrado' });

    let qrCode = alumno.qr_code;
    if (!qrCode) {
      qrCode = await generateStudentQrCode(alumno.id, alumno.nombre);
      await pool.execute('UPDATE usuarios SET qr_code = ? WHERE id = ?', [qrCode, alumno.id]);
    }

    res.json({ qr_code: qrCode });
  } catch (err) {
    res.status(500).json({
      error: err.message
    });
  }
});

app.get('/api/alumno/horarios', verifyToken, verifyRole('alumno'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.nombre AS curso, h.dia, h.hora_inicio, h.hora_fin, h.aula
      FROM curso_alumno ca
      INNER JOIN cursos c ON ca.curso_id = c.id
      INNER JOIN horarios h ON h.curso_id = c.id
      WHERE ca.alumno_id = ?
      ORDER BY c.nombre, h.hora_inicio
    `, [req.usuario.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/alumno/asistencias', verifyToken, verifyRole('alumno'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.nombre AS curso, cl.fecha, cl.hora_inicio, COALESCE(a.estado, 'ausente') AS estado,
             ROUND(AVG(CASE WHEN a.estado='presente' THEN 100 ELSE 0 END) OVER (PARTITION BY c.id),2) AS porcentaje
      FROM curso_alumno ca
      INNER JOIN cursos c ON ca.curso_id = c.id
      LEFT JOIN clases cl ON cl.curso_id = c.id
      LEFT JOIN asistencias a ON a.clase_id = cl.id AND a.alumno_id = ca.alumno_id
      WHERE ca.alumno_id = ?
      ORDER BY cl.fecha DESC
    `, [req.usuario.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/alumno/notas', verifyToken, verifyRole('alumno'), async (req, res) => {
  try {
    const [rows] = await pool.execute(`
      SELECT c.nombre AS curso, n.nota, n.descripcion, n.fecha
      FROM notas n
      INNER JOIN cursos c ON n.curso_id = c.id
      WHERE n.alumno_id = ?
      ORDER BY n.fecha DESC
    `, [req.usuario.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.get('/api/notas/curso/:id', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    if (!(await isProfessorCourse(req.usuario.id, req.params.id))) return res.status(403).json({ error: 'Sin permisos' });
    const [rows] = await pool.execute(`
      SELECT n.id, n.alumno_id, u.nombre AS alumno, n.curso_id, n.nota, n.descripcion, n.fecha
      FROM notas n
      INNER JOIN usuarios u ON n.alumno_id = u.id
      WHERE n.curso_id = ?
      ORDER BY u.nombre, n.fecha DESC
    `, [req.params.id]);
    res.json(rows);
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.post('/api/notas', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    const { alumno_id, curso_id, nota, descripcion } = req.body;
    if (!(await isProfessorCourse(req.usuario.id, curso_id))) return res.status(403).json({ error: 'Sin permisos' });
    const [result] = await pool.execute('INSERT INTO notas (alumno_id, curso_id, nota, descripcion) VALUES (?, ?, ?, ?)', [alumno_id, curso_id, nota, descripcion || null]);
    res.status(201).json({ id: result.insertId, alumno_id, curso_id, nota, descripcion });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.put('/api/notas/:id', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    const { nota, descripcion } = req.body;
    await pool.execute('UPDATE notas SET nota = ?, descripcion = ? WHERE id = ?', [nota, descripcion || null, req.params.id]);
    res.json({ id: Number(req.params.id), nota, descripcion });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

app.delete('/api/notas/:id', verifyToken, verifyRole('profesor'), async (req, res) => {
  try {
    await pool.execute('DELETE FROM notas WHERE id = ?', [req.params.id]);
    res.json({ message: 'Nota eliminada' });
  } catch (err) {
    res.status(500).json({ error: err.message });
  }
});

initDB()
  .then(() => {
    app.listen(3000, () => console.log('Servidor en http://localhost:3000'));
  })
  .catch((err) => {
    console.error('Error al iniciar:', err.message);
    process.exit(1);
  });
