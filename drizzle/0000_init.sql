CREATE TABLE `clinicas` (
	`id` text PRIMARY KEY NOT NULL,
	`nombre` text NOT NULL,
	`slug` text NOT NULL,
	`direccion` text,
	`telefono` text,
	`timezone` text DEFAULT 'America/Argentina/Buenos_Aires' NOT NULL,
	`activa` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `clinicas_slug_uidx` ON `clinicas` (`slug`);--> statement-breakpoint
CREATE INDEX `clinicas_activa_idx` ON `clinicas` (`activa`);--> statement-breakpoint
CREATE TABLE `notas_clinicas` (
	`id` text PRIMARY KEY NOT NULL,
	`clinica_id` text NOT NULL,
	`paciente_id` text NOT NULL,
	`turno_id` text,
	`profesional_id` text NOT NULL,
	`contenido` text NOT NULL,
	`diagnostico` text,
	`indicaciones_paciente` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`clinica_id`) REFERENCES `clinicas`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`paciente_id`) REFERENCES `pacientes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`turno_id`) REFERENCES `turnos`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`profesional_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE INDEX `notas_clinicas_clinica_paciente_fecha_idx` ON `notas_clinicas` (`clinica_id`,`paciente_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notas_clinicas_turno_idx` ON `notas_clinicas` (`turno_id`);--> statement-breakpoint
CREATE INDEX `notas_clinicas_clinica_profesional_idx` ON `notas_clinicas` (`clinica_id`,`profesional_id`);--> statement-breakpoint
CREATE TABLE `pacientes` (
	`id` text PRIMARY KEY NOT NULL,
	`clinica_id` text NOT NULL,
	`nombre` text NOT NULL,
	`apellido` text NOT NULL,
	`dni` text NOT NULL,
	`telefono` text NOT NULL,
	`email` text,
	`fecha_nacimiento` text,
	`obra_social` text,
	`numero_afiliado` text,
	`notas_generales` text,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`clinica_id`) REFERENCES `clinicas`(`id`) ON UPDATE no action ON DELETE restrict
);
--> statement-breakpoint
CREATE UNIQUE INDEX `pacientes_clinica_dni_uidx` ON `pacientes` (`clinica_id`,`dni`);--> statement-breakpoint
CREATE INDEX `pacientes_clinica_apellido_nombre_idx` ON `pacientes` (`clinica_id`,`apellido`,`nombre`);--> statement-breakpoint
CREATE INDEX `pacientes_clinica_telefono_idx` ON `pacientes` (`clinica_id`,`telefono`);--> statement-breakpoint
CREATE TABLE `pagos` (
	`id` text PRIMARY KEY NOT NULL,
	`clinica_id` text NOT NULL,
	`turno_id` text NOT NULL,
	`monto` integer NOT NULL,
	`moneda` text DEFAULT 'ARS' NOT NULL,
	`proveedor` text NOT NULL,
	`external_id` text,
	`estado` text DEFAULT 'pendiente' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`clinica_id`) REFERENCES `clinicas`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`turno_id`) REFERENCES `turnos`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "pagos_monto_pos_chk" CHECK("pagos"."monto" > 0),
	CONSTRAINT "pagos_moneda_len_chk" CHECK(length("pagos"."moneda") = 3),
	CONSTRAINT "pagos_proveedor_chk" CHECK("pagos"."proveedor" IN ('mercado_pago', 'efectivo', 'transferencia')),
	CONSTRAINT "pagos_estado_chk" CHECK("pagos"."estado" IN ('pendiente', 'aprobado', 'rechazado'))
);
--> statement-breakpoint
CREATE INDEX `pagos_clinica_turno_idx` ON `pagos` (`clinica_id`,`turno_id`);--> statement-breakpoint
CREATE INDEX `pagos_clinica_estado_fecha_idx` ON `pagos` (`clinica_id`,`estado`,`created_at`);--> statement-breakpoint
CREATE UNIQUE INDEX `pagos_proveedor_external_id_uidx` ON `pagos` (`proveedor`,`external_id`) WHERE "pagos"."external_id" IS NOT NULL;--> statement-breakpoint
CREATE TABLE `turnos` (
	`id` text PRIMARY KEY NOT NULL,
	`clinica_id` text NOT NULL,
	`paciente_id` text NOT NULL,
	`profesional_id` text NOT NULL,
	`fecha_hora_inicio` integer NOT NULL,
	`fecha_hora_fin` integer NOT NULL,
	`duracion_minutos` integer NOT NULL,
	`estado` text DEFAULT 'pendiente' NOT NULL,
	`modalidad` text DEFAULT 'presencial' NOT NULL,
	`motivo_consulta` text,
	`recordatorio_enviado` integer DEFAULT false NOT NULL,
	`senia_requerida` integer,
	`estado_pago` text DEFAULT 'no_aplica' NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`clinica_id`) REFERENCES `clinicas`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`paciente_id`) REFERENCES `pacientes`(`id`) ON UPDATE no action ON DELETE restrict,
	FOREIGN KEY (`profesional_id`) REFERENCES `usuarios`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "turnos_duracion_pos_chk" CHECK("turnos"."duracion_minutos" > 0),
	CONSTRAINT "turnos_rango_valido_chk" CHECK("turnos"."fecha_hora_fin" > "turnos"."fecha_hora_inicio"),
	CONSTRAINT "turnos_senia_no_neg_chk" CHECK("turnos"."senia_requerida" IS NULL OR "turnos"."senia_requerida" >= 0),
	CONSTRAINT "turnos_estado_chk" CHECK("turnos"."estado" IN ('pendiente', 'confirmado', 'en_sala', 'en_consulta', 'completado', 'cancelado', 'ausente')),
	CONSTRAINT "turnos_modalidad_chk" CHECK("turnos"."modalidad" IN ('presencial', 'telemedicina')),
	CONSTRAINT "turnos_estado_pago_chk" CHECK("turnos"."estado_pago" IN ('no_aplica', 'pendiente', 'pagado', 'reembolsado'))
);
--> statement-breakpoint
CREATE INDEX `turnos_agenda_idx` ON `turnos` (`clinica_id`,`profesional_id`,`fecha_hora_inicio`);--> statement-breakpoint
CREATE UNIQUE INDEX `turnos_profesional_inicio_activo_uidx` ON `turnos` (`clinica_id`,`profesional_id`,`fecha_hora_inicio`) WHERE "turnos"."estado" != 'cancelado';--> statement-breakpoint
CREATE INDEX `turnos_clinica_paciente_idx` ON `turnos` (`clinica_id`,`paciente_id`);--> statement-breakpoint
CREATE INDEX `turnos_clinica_estado_inicio_idx` ON `turnos` (`clinica_id`,`estado`,`fecha_hora_inicio`);--> statement-breakpoint
CREATE INDEX `turnos_recordatorios_idx` ON `turnos` (`recordatorio_enviado`,`estado`,`fecha_hora_inicio`);--> statement-breakpoint
CREATE TABLE `usuarios` (
	`id` text PRIMARY KEY NOT NULL,
	`clinica_id` text NOT NULL,
	`nombre` text NOT NULL,
	`email` text NOT NULL,
	`password_hash` text NOT NULL,
	`rol` text DEFAULT 'medico' NOT NULL,
	`especialidad` text,
	`activo` integer DEFAULT true NOT NULL,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	FOREIGN KEY (`clinica_id`) REFERENCES `clinicas`(`id`) ON UPDATE no action ON DELETE restrict,
	CONSTRAINT "usuarios_rol_chk" CHECK("usuarios"."rol" IN ('admin', 'medico', 'recepcionista'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX `usuarios_email_uidx` ON `usuarios` (`email`);--> statement-breakpoint
CREATE INDEX `usuarios_clinica_idx` ON `usuarios` (`clinica_id`);--> statement-breakpoint
CREATE INDEX `usuarios_clinica_rol_activo_idx` ON `usuarios` (`clinica_id`,`rol`,`activo`);