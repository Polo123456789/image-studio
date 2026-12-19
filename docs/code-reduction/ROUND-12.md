# Tanda 12: entorno de pruebas completo, sin recortes

Inicio: 2026-12-06 04:18:53 UTC. Base:
`373dc12b901249d6dd308aa6bb43df1f7dce35c3`.
Prioridad: habilitar la CLI SQLite genuina y ejecutar todas las comprobaciones.
No se modifica ninguna fuente, test, dependencia del proyecto ni archivo de
producción. Sólo instalación aislada de herramientas en el workspace y documentación.

## Comando listo para Codex

En cada shell nueva, dentro de /workspace/image-studio-reduce:

```sh
source /workspace/.cloud-tools/sqlite3/activate.sh
bun test --timeout 30000
bun run build
bun run typecheck
```

Para repetir primero las dos pruebas que estaban bloqueadas:

```sh
source /workspace/.cloud-tools/sqlite3/activate.sh
bun test scripts/migrate-studio-images.test.ts
```

Son las pruebas de migración de imágenes; las pruebas de restauración de backups
ya existían y también se ejecutan dentro de la suite completa. No se omite,
reemplaza ni cambia ningún test.

## CLI genuina, aislada y verificada

El contenedor no tenía sqlite3 ni el helper cloud-agent-packages disponible.
Se descargaron los paquetes oficiales Debian trixie amd64, versión fijada
3.46.1-7+deb13u2, desde https://deb.debian.org/debian:

- sqlite3 (CLI).
- libsqlite3-0, la biblioteca exacta requerida por ese paquete.

Se extrajeron con dpkg-deb en /workspace/.cloud-tools/sqlite3/root, sin instalar
ni actualizar paquetes del sistema. La biblioteca SQLite del sistema permanece
en **3.46.1-7+deb13u1**, igual que al empezar. Los paquetes/archivos del proyecto y
su lockfile no cambian. No se tocaron configuraciones, credenciales o datos reales.

La cadena de verificación fue:

1. sqv verificó la firma del InRelease de Debian con el keyring del sistema.
2. El SHA256 del índice Packages descomprimido coincide con el Release autenticado:
   4f2c68d67001d595fbd343f6dbad44468953a51c4d9dec3a4803249f6e295940.
3. Los dos .deb descargados coinciden con los SHA256 de ese índice autenticado.
4. file identifica sqlite3 como un ELF x86-64 real; sqlite3 --version y la consulta
   SQL sqlite_version()/sqlite_source_id() se ejecutaron correctamente.
5. ldd confirma que la CLI carga la biblioteca emparejada dentro del directorio
   aislado. También se guardaron hashes de ambos binarios extraídos.

El ejecutable es:

`/workspace/.cloud-tools/sqlite3/root/usr/bin/sqlite3`

**No es una fixture ni un wrapper que imite SQLite.** activate.sh sólo establece
PATH y LD_LIBRARY_PATH para esta shell; sqlite3 es el binario ELF original del
paquete Debian. La activación no modifica el entorno de ningún proceso de
producción ni los binarios del sistema.

También expone el Bun 1.3.14 previamente disponible en la caché de Codex, sin
actualizar dependencias. Node permanece v24.19.0 del runtime seleccionado (véase
round-12/environment.json para la versión exacta observada).

APT emitió un aviso al leer una configuración del sistema no accesible; no impidió
las descargas ni su verificación. No se deshabilitó autenticación o TLS y no se
necesitaron permisos elevados.

## Orden y resultados reales

Se ejecutaron primero las dos pruebas bloqueadas y sólo después la suite completa,
build y typecheck, en secuencia:

| Comprobación | Resultado |
| --- | --- |
| migrate-studio-images.test.ts | **2 pasan, 0 fallan**, 16 assertions |
| bun test --timeout 30000 | **246 pasan, 0 fallan**, 26 archivos, 971 assertions |
| bun run build | **Pasa**, exit 0 |
| bun run typecheck | **Pasa**, exit 0 |

Los dos tests ahora usan la CLI real para crear/consultar sus bases temporales y
para ejecutar el migrador. La suite incluye los tests de backups y sus esquemas
históricos. No hubo un fallo real que necesitara comparación con un worktree de
baseline desechable, por lo que no se creó uno ni se repitieron comprobaciones
innecesarias.

La aplicación no se arrancó contra datos reales. El build generó sus artefactos
locales habituales; no se desplegó, publicó ni empujó nada.

## Evidencia y estado retomable

round-12/ contiene:

- package-manifest.json: origen, versión y SHA256 de los .deb.
- debian-signatures.txt y packages-index.sha256: cadena de autenticación.
- binaries.sha256, cli-smoke.json, library-resolution.txt y environment.json.
- system-package-unchanged.txt y logs de los cuatro checks.

Los .deb, biblioteca y binario permanecen fuera del repositorio, bajo
/workspace/.cloud-tools/sqlite3. AGENTS.md documenta la activación y corrige sus
indicaciones antiguas sobre los scripts de verificación.

No hay recortes ni cambios en los criterios LOC: siguen **15179 LOC propias de
producción**, acumulado eliminado **175 (1,140 %)**. Se verificó con git diff que
app, server, shared, scripts, package.json, lockfile y configuración coinciden con
373dc12. La copia original de Pablo permanece limpia.

Tanda terminada con evidencia local. No quedan comprobaciones pendientes ni
bloqueos de permisos. No iniciar más recortes sin nueva autorización.
