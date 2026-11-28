# Renombramiento Clínico CEC — Aplicación de Escritorio Tauri 2

Aplicación de escritorio de alto rendimiento diseñada con **Tauri 2 (Rust + React + TypeScript + Tailwind CSS)** para la estandarización y renombramiento masivo de facturas clínicas y gestión de anexos técnicos FOMAG.

---

## 🏛️ Arquitectura Modular del Proyecto

El proyecto está diseñado con estricta separación de responsabilidades: la lógica de negocio y operaciones de archivos están totalmente desacopladas de la capa visual.

```text
Renombramiento-CEC/
├── src/                                  # CAPA DE INTERFAZ Y EXPERIENCIA DE USUARIO (Frontend)
│   ├── types/
│   │   └── clinical.ts                   # Contratos de datos, modelos de factura y parametrización
│   ├── services/
│   │   ├── renameEngine.ts               # Motor puro de reglas, expresiones regulares y formateo
│   │   ├── storageService.ts             # Persistencia permanente de parámetros en disco
│   │   └── fileService.ts                # Interacción con sistema de archivos y llamadas nativas Tauri
│   ├── components/
│   │   ├── layout/
│   │   │   └── Navbar.tsx                # Cabecera con estado en vivo (NIT, modo, FOMAG)
│   │   ├── dashboard/
│   │   │   ├── FolderSelector.tsx        # Selección de directorio / historial reciente
│   │   │   ├── QuickControls.tsx         # Selector FVS/FEV, switch FOMAG y botón de ejecución
│   │   │   ├── SummaryCards.tsx          # Tarjetas de balance (detectadas, pendientes, éxito)
│   │   │   ├── PreviewTable.tsx          # Tabla de vista previa en tiempo real
│   │   │   └── ExecutionLogs.tsx         # Consola de auditoría y trazabilidad
│   │   └── settings/
│   │       └── SettingsModal.tsx         # Modal de parametrización permanente
│   ├── App.tsx                           # Orquestador del flujo
│   ├── main.tsx                          # Punto de montaje de React
│   └── index.css                         # Estilos con paleta ejecutiva slate/charcoal (sin neones)
│
├── src-tauri/                            # MOTOR NATIVO (Backend en Rust)
│   ├── src/
│   │   ├── lib.rs                        # Comandos nativos: scan_invoices y rename_invoice
│   │   └── main.rs                       # Inicializador de la aplicación de escritorio
│   ├── capabilities/
│   │   └── default.json                  # Permisos del sistema de archivos (Tauri 2)
│   ├── Cargo.toml                        # Dependencias de Rust (serde, walkdir, regex, tauri)
│   └── tauri.conf.json                   # Configuración de ventana y empaquetado
│
├── package.json                          # Dependencias de Node.js / Vite
├── tsconfig.json                         # Configuración de TypeScript en modo estricto
└── vite.config.ts                        # Bundler ultra rápido
```

---

## ⚙️ Reglas de Negocio Implementadas

1. **Búsqueda Recursiva de Facturas Clínicas**:
   - Escanea el directorio seleccionado y sus subcarpetas buscando coincidencias con el patrón de facturación `FCXXXXXX` (ej: `FC729401`).
   - Ubica el archivo PDF original de la factura dentro de su respectiva carpeta.

2. **Parametrización Persistente**:
   - El **NIT** de la entidad prestadora de salud se parametriza una sola vez y queda almacenado de forma permanente en el equipo, persistiendo entre cierres y reinicios de la aplicación.
   - Plantilla configurable con etiquetas dinámicas: `{PREFIJO}_{NIT}_{FACTURA}.pdf`.

3. **Selector Rápido de Tipo de Factura**:
   - Permite alternar instantáneamente entre los prefijos reglamentarios (`FVS` y `FEV`) o agregar prefijos personalizados.
   - La tabla de vista previa actualiza de inmediato el nombre proyectado en tiempo real sin modificar los archivos físicos hasta que se confirme la ejecución.

4. **Inyección Controlada del Anexo FOMAG**:
   - Mediante el interruptor **FOMAG**:
     - **Si está ACTIVO**: El sistema verifica si la carpeta de la factura ya posee el anexo técnico. Si no lo tiene, copia automáticamente el archivo PDF configurado en la parametrización dentro de la subcarpeta.
     - **Si está INACTIVO**: Omite cualquier modificación sobre el anexo.
   - El archivo modelo de FOMAG se carga y vincula desde la ventana de **Parametrización**.

5. **Auditoría y Seguridad**:
   - Cada acción genera un registro con fecha/hora y nivel de severidad (`INFO`, `SUCCESS`, `WARNING`, `ERROR`).
   - Los archivos que ya han sido renombrados se marcan como `Ya renombrado` para prevenir sobreescrituras accidentales.

---

## 🚀 Cómo Ejecutar la Aplicación

### Modo Desarrollo Rápido (Navegador)
Para explorar la interfaz, probar los filtros y validar la parametrización visualmente:
```bash
npm run dev
```
Abre en tu navegador `http://localhost:1420`.

### Modo Escritorio Nativo (Tauri 2)
Una vez que tengas instalado el compilador de **Rust** (`rustup`) y **Visual Studio C++ Build Tools**:
```bash
npm run tauri dev
```
Esto compilará el binario nativo `.exe` en Windows y abrirá la ventana de escritorio.

---

## 🎨 Paleta de Diseño
La interfaz fue construida con una estética ejecutiva, sobria y profesional adecuada para el ámbito administrativo hospitalario:
- Fondo profundo: Navy Slate (`#0a0f1d`, `#0f172a`).
- Paneles y tarjetas: Slate (`#111827`, `#182234`) con bordes sutiles en `#233249`.
- Acentos funcionales: Azul ejecutivo y Verde azulado clínico (`#0d9488`).
- Libre de tonalidades neón estridentes.
