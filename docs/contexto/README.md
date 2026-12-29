# Contexto para retomar NC-app en una conversación nueva

Actualizado: 10 dic 2026, por [CLAUDE] Claude. Léelo después de `AGENTS.md`.

## Cómo empezar la conversación nueva

1. Trabaja desde **`main`**: desde el 10 dic 2026 tiene todo (Uriel lo autorizó; si la prueba en
   ROCKET encuentra fallas, se corrigen en ramas nuevas).
2. Lee, en este orden: `AGENTS.md` (reglas y **pendientes**), este archivo, `Consejo.md` (última
   entrada), `docs/plan-fase3.md` y `docs/guia-prueba-noche.md`.
3. Comprueba que todo pase: `npm ci`, `npx tsc --noEmit`, `npx expo lint`, `npx jest`
   (172 pasan, 18 se saltan porque necesitan la PC).

## Qué es

APK nativa (Expo, React Native, TypeScript) para NC Operativo. Habla con el servidor local de
Office 8-Bit en la PC (ROCKET), ruta `/api/operativo/`, solo por HTTPS en la red privada. La PC
manda: la app reutiliza sus reglas (cobros, gastos, corte) y no tiene registros propios.

## Ramas (cada una sale de la anterior)

> **Al 21 dic 2026:** todas estas ramas ya están en `main`, junto con los ajustes del Motorola, el
> puente con la PC y los paquetes por subir. La auditoría de Codex (`estructura/auditoria-rendimiento`)
> también se integró el 21 dic. El estado vigente está en los pendientes de `AGENTS.md`.

| Rama | Qué trae |
|---|---|
| `estructura/esqueleto`, `estructura/lectura` | Fases 0 y 1: esqueleto y pantallas de lectura |
| `estructura/escritura-offline` | Fase 2: pedido nuevo, cola de envíos, sincronización, uso sin conexión |
| `estructura/ajustes-fase2` | Calendario y reloj del teléfono, "Es otra clienta", bloqueo con huella/patrón/PIN |
| `estructura/certificado-nc` | Autoridad de certificados local de NC; la APK solo confía en ella para la PC |
| `estructura/fase3-cobros` | 3.1 Registrar cobro (abono) sin duplicar |
| `estructura/fase3-liquidacion` | 3.2 Botón "Liquidar saldo" |
| `estructura/fase3-gastos` | 3.5 Gastos del taller (Ventas → Registrar gasto), también sin conexión |
| `estructura/fase3-corte` | 3.4 Corte de caja ciego y validación de administración; guía de la prueba en ROCKET |
| `estructura/ajustes-textos` | Quita el aviso viejo de cobro en el detalle |
| `estructura/diseno-visual` | Jerarquía visual, colores con significado, costuras e íconos |

## Decisiones ya tomadas por Uriel (no volver a preguntar)

- Presupuesto $0. Repo público: nada de credenciales ni datos reales.
- Tablas locales aprobadas: `cache_orders`, `cache_clients`, `cache_config`, `outbox`,
  `local_meta`. Los cobros y gastos por enviar viven en `local_meta` (sin cambiar el esquema).
- Dependencias aprobadas: `@react-native-community/datetimepicker`, `expo-local-authentication`,
  `lucide-react-native` y `react-native-svg` (íconos).
- Diseño: se conserva la identidad Couture Luxury (marfil, crema, café, dorado) y se suman solo
  `vino` (por cobrar o atraso) y `olivo` (hecho o liquidado). Un solo bloque fuerte por pantalla,
  listas separadas con `Seam` (costura punteada) y `MenuRow` con ícono, en `src/components/ui.tsx`.
- Certificado: autoridad local de NC; la APK trae solo su certificado público y solo para la
  dirección de la PC. Sin HTTP de respaldo. Ver `docs/certificado-nc.md`.
- Corte: las colaboradoras capturan el efectivo contado y cada gasto de caja (concepto y
  monto); Uriel valida. Va solo en línea porque la PC no le pone `request_key`.
- Avance, listo y entrega (3.3) se hicieron **antes** de la prueba en el Motorola: Uriel lo adelantó el
  29 dic 2026 para armar una sola APK.
- Sin conexión, la clienta recibe un comprobante provisional sin QR (el QR lo genera la PC).
- Todo se integró a `main` el 10 dic 2026 por orden de Uriel; las fallas de la prueba se corrigen
  después. Nada de datos reales hasta que Uriel revise la prueba.
- Paquete Android: `mx.nancycouture.app`. No tocar el repo de Office 8-Bit (solo leerlo).

## Lo que se comprobó en la nube (10 dic 2026)

Con una copia del servidor real de Office 8-Bit y datos inventados: prueba de contrato 18/18
por HTTP y por HTTPS con el certificado de NC; un certificado de otra autoridad se rechaza; sin
cifrar no responde. La APK no se pudo armar en la nube (sin acceso al SDK de Android).

## Detalles que ahorran tiempo

- `expo install` falla en la nube (api.expo.dev bloqueado): usar `EXPO_OFFLINE=1 npx expo install`.
- La prueba de contrato se puede repetir: cada corrida usa nombres, celulares y claves propios.
- GitHub Actions (`.github/workflows/pruebas.yml`) corre tipos, lint y pruebas en cada subida.
- Con HTTPS, la PC no deja crear la primera cuenta por la red (403): se crea antes, por HTTP local.
- El servidor de la PC: `operativo/operativo_*.py` y `server/__init__.py` en Office 8-Bit.
