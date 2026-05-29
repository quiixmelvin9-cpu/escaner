DROP DATABASE IF EXISTS escuela_db;
CREATE DATABASE escuela_db CHARACTER SET utf8mb4 COLLATE utf8mb4_unicode_ci;
USE escuela_db;
SET NAMES utf8mb4;

CREATE TABLE IF NOT EXISTS carreras (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(150) UNIQUE NOT NULL,
  descripcion TEXT,
  activo TINYINT DEFAULT 1,
  activa TINYINT DEFAULT 1,
  creado_en DATETIME DEFAULT CURRENT_TIMESTAMP
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS usuarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  nombre VARCHAR(100) NOT NULL,
  email VARCHAR(100) UNIQUE NOT NULL,
  password_hash VARCHAR(255) NOT NULL,
  password_visible VARCHAR(100),
  qr_code LONGTEXT,
  rol ENUM('administrador','profesor','alumno') NOT NULL,
  carrera_id INT NULL,
  activo TINYINT DEFAULT 1,
  creado_en DATETIME DEFAULT CURRENT_TIMESTAMP,
  FOREIGN KEY (carrera_id) REFERENCES carreras(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS carrera_profesor (
  id INT AUTO_INCREMENT PRIMARY KEY,
  carrera_id INT NOT NULL,
  profesor_id INT NOT NULL,
  UNIQUE KEY unico_carrera_profesor (carrera_id, profesor_id),
  FOREIGN KEY (carrera_id) REFERENCES carreras(id),
  FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS cursos (
  id INT AUTO_INCREMENT PRIMARY KEY,
  carrera_id INT NULL,
  nombre VARCHAR(100) NOT NULL,
  descripcion TEXT,
  activo TINYINT DEFAULT 1,
  FOREIGN KEY (carrera_id) REFERENCES carreras(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS horarios (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  dia ENUM('lunes','martes','miércoles','jueves','viernes','sábado') NOT NULL,
  hora_inicio TIME NOT NULL,
  hora_fin TIME NOT NULL,
  aula VARCHAR(50),
  FOREIGN KEY (curso_id) REFERENCES cursos(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS curso_profesor (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  profesor_id INT NOT NULL,
  UNIQUE KEY unico (curso_id, profesor_id),
  FOREIGN KEY (curso_id) REFERENCES cursos(id),
  FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS curso_alumno (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  alumno_id INT NOT NULL,
  UNIQUE KEY unico (curso_id, alumno_id),
  FOREIGN KEY (curso_id) REFERENCES cursos(id),
  FOREIGN KEY (alumno_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS clases (
  id INT AUTO_INCREMENT PRIMARY KEY,
  curso_id INT NOT NULL,
  profesor_id INT NOT NULL,
  fecha DATE NOT NULL,
  hora_inicio TIME NOT NULL,
  ventana_minutos INT DEFAULT 15,
  FOREIGN KEY (curso_id) REFERENCES cursos(id),
  FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS qr_tokens (
  id INT AUTO_INCREMENT PRIMARY KEY,
  clase_id INT NOT NULL,
  token VARCHAR(255) UNIQUE NOT NULL,
  expira_en DATETIME NOT NULL,
  FOREIGN KEY (clase_id) REFERENCES clases(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS sesiones_asistencia (
  id INT AUTO_INCREMENT PRIMARY KEY,
  clase_id INT NOT NULL,
  profesor_id INT NOT NULL,
  abierta_en DATETIME DEFAULT CURRENT_TIMESTAMP,
  cerrada_en DATETIME,
  activa TINYINT DEFAULT 1,
  FOREIGN KEY (clase_id) REFERENCES clases(id),
  FOREIGN KEY (profesor_id) REFERENCES usuarios(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS asistencias (
  id INT AUTO_INCREMENT PRIMARY KEY,
  alumno_id INT NOT NULL,
  clase_id INT NOT NULL,
  hora_registro DATETIME DEFAULT CURRENT_TIMESTAMP,
  estado ENUM('presente','ausente','justificada') DEFAULT 'presente',
  UNIQUE KEY unico (alumno_id, clase_id),
  FOREIGN KEY (alumno_id) REFERENCES usuarios(id),
  FOREIGN KEY (clase_id) REFERENCES clases(id)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS notas (
  id INT AUTO_INCREMENT PRIMARY KEY,
  alumno_id INT NOT NULL,
  curso_id INT NOT NULL,
  nota DECIMAL(5,2),
  descripcion VARCHAR(255),
  fecha DATE DEFAULT (CURRENT_DATE),
  FOREIGN KEY (alumno_id) REFERENCES usuarios(id),
  FOREIGN KEY (curso_id) REFERENCES cursos(id)
) ENGINE=InnoDB;

INSERT IGNORE INTO carreras (id, nombre, descripcion, activo, activa) VALUES
(1, 'Computación', 'Carrera orientada al desarrollo de software, programación, bases de datos, redes y tecnologías informáticas.', 1, 1),
(2, 'Electrónica', 'Carrera orientada a circuitos electrónicos, sistemas digitales, mantenimiento y tecnología eléctrica.', 1, 1);

INSERT IGNORE INTO usuarios (id, nombre, email, password_hash, password_visible, rol, carrera_id, activo) VALUES
(1, 'Administrador', 'admin@escuela.com', '$2a$10$dYdKAA7hH.FaTQvkAQDe8ebVStMfAWyNvO0JUBV7XOQgUz19WpIpO', '1234', 'administrador', NULL, 1),
(2, 'Profesor Uno', 'profesor1@escuela.com', '$2a$10$RFHqQo3qQd8NM1rdiAQ2eO9M.kjPE5f4XrD87oK8mCXkFeLxDx7/a', 'prof123', 'profesor', NULL, 1),
(3, 'Profesor Dos', 'profesor2@escuela.com', '$2a$10$RFHqQo3qQd8NM1rdiAQ2eO9M.kjPE5f4XrD87oK8mCXkFeLxDx7/a', 'prof123', 'profesor', NULL, 1),
(4, 'Alumno Uno', 'alumno1@escuela.com', '$2a$10$J77JICoDNxzra22F6e71QuM0x48nHkOEiCYXBB0rJWW0PM6leM5Me', 'alum123', 'alumno', 1, 1),
(5, 'Alumno Dos', 'alumno2@escuela.com', '$2a$10$J77JICoDNxzra22F6e71QuM0x48nHkOEiCYXBB0rJWW0PM6leM5Me', 'alum123', 'alumno', 1, 1),
(6, 'Alumno Tres', 'alumno3@escuela.com', '$2a$10$J77JICoDNxzra22F6e71QuM0x48nHkOEiCYXBB0rJWW0PM6leM5Me', 'alum123', 'alumno', 1, 1);

INSERT IGNORE INTO cursos (id, carrera_id, nombre, descripcion, activo) VALUES
(1, 1, 'Matemáticas III', 'Curso de prueba', 1);

INSERT IGNORE INTO carrera_profesor (carrera_id, profesor_id) VALUES
(1, 2);

INSERT IGNORE INTO curso_profesor (curso_id, profesor_id) VALUES
(1, 2);

INSERT IGNORE INTO curso_alumno (curso_id, alumno_id) VALUES
(1, 4),
(1, 5),
(1, 6);

INSERT IGNORE INTO horarios (curso_id, dia, hora_inicio, hora_fin, aula) VALUES
(1, 'lunes', '08:00:00', '09:30:00', 'A-101');
