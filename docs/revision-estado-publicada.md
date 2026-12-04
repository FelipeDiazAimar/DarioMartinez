# Estado `publicada` en `/revision`

Este documento explica cómo marcar una pieza de `/revision` como **`publicada`** cuando se toma para subirla a redes o a la web.

## Estados válidos

Definidos en `src/lib/revision-tipos.ts`:

```ts
export const ESTADOS = ['pendiente', 'correcciones', 'aprobado', 'desaprobado', 'publicada'] as const;
```

- Valor exacto del estado: `"publicada"`
- Etiqueta visible: **Publicada** (en filtros: **Publicadas**)
- Color de badge/borde: violeta (`bg-purple-700` / `border-purple-700`)

---

## Opción 1: Marcar como `publicada` directo en Supabase Storage (recomendado para scripts / IA)

El estado de cada pieza se guarda en el bucket privado `revision` (o `process.env.REVISION_BUCKET`), dentro de la carpeta `estado/`, con archivos versionados por timestamp:

```
estado/<id>__<timestamp_ms>.json
```

> **Importante:** Nunca sobrescribir un archivo existente; siempre subir un archivo nuevo con `Date.now()` para que el almacén y la caché del servidor tomen la última versión.

### Pasos

1. Listar `estado/` en el bucket `revision` y buscar el último archivo que empiece con `<id>__` (ordenado alfabéticamente ascendente, tomar el último).
2. Descargar y parsear ese JSON (si no existe ninguno, partir de `REVISION_VACIA`).
3. Crear el nuevo objeto conservando todos los campos existentes (`comentarios`, `descripcion`, `textos`, `autor`, `contenidoActualizado`) y actualizar:
   - `estado`: `"publicada"`
   - `actualizado`: `new Date().toISOString()`
4. Subir el JSON a `estado/<id>__${Date.now()}.json` con `contentType: 'application/json'`.

### Ejemplo en Node.js

```js
const { data: lista } = await storage.list('estado', {
  limit: 1000,
  sortBy: { column: 'name', order: 'asc' },
});
const versiones = (lista ?? []).map((x) => x.name).filter((n) => n.startsWith(`${id}__`)).sort();

let actual = {
  estado: 'pendiente',
  comentarios: [],
  descripcion: null,
  textos: {},
  autor: '',
  actualizado: null,
  contenidoActualizado: null,
};

if (versiones.length) {
  const { data } = await storage.download(`estado/${versiones.at(-1)}`);
  actual = JSON.parse(await data.text());
}

const nueva = {
  ...actual,
  estado: 'publicada',
  actualizado: new Date().toISOString(),
};

await storage.upload(`estado/${id}__${Date.now()}.json`, JSON.stringify(nueva), {
  contentType: 'application/json',
});
```

---

## Opción 2: Marcar como `publicada` vía API HTTP

Endpoint: `POST /api/revision/pieza`

- Requiere la cookie de respuestas (`revision_r`, obtenida con `POST /api/revision/acceso` usando `REVISION_PIN_RESPUESTA`).
- Body JSON:

```json
{
  "accion": "publicar",
  "id": "2026-11-23-publicacion-sorteo-auriculares"
}
```

Respuesta `200`: devuelve `{ revision }` con `estado: "publicada"`.
