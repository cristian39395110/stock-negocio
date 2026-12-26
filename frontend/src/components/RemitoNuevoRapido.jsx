
import React from "react";
import AltaRapidaProducto from "./AltaRapidaProducto";

// Producto nuevo desde un renglón del remito.
// Usa la misma alta rápida que Productos (detección local por nombre y por lo que
// leyó la IA, sin consultas extra), con los márgenes habituales del negocio.
// Devuelve el mismo formato que antes: el producto se crea al confirmar el remito.
export default function RemitoNuevoRapido({
  detalle,
  catalogo = [],
  onSave,
  onCancel,
  onAvanzado,
  disabled
}) {
  const revision = detalle.revision || {};

  return (
    <AltaRapidaProducto
      modo="remito"
      productos={catalogo}
      disabled={disabled}
      inicial={{
        nombre: detalle.descripcionOriginal || "",
        costoEnvase: revision.costoCompra ?? "",
        cantidad: revision.cantidad,
        datosExtraidos: detalle.datosExtraidos || {}
      }}
      onGuardar={datos => onSave(datos)}
      onCancelar={onCancel}
      onAvanzado={onAvanzado ? () => onAvanzado() : undefined}
    />
  );
}
