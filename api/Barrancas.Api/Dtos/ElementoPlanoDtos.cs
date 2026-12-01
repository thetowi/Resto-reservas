namespace Barrancas.Api.Dtos;

// DTOs de los elementos de referencia del plano visual (ventana, cocina,
// bodega, isla, mueble, etc. — ver Models/ElementoPlano.cs). Son globales
// (no dependen de fecha/turno), igual que las mesas: cualquier cambio se
// transmite a todos los clientes conectados.

public record ElementoPlanoDto(
    int Id,
    string Etiqueta,
    double PosX,
    double PosY,
    double Ancho,
    double Alto,
    int SalonId,
    string? Tipo = null,
    string? Variante = null,
    int Rotacion = 0
);

// Se crea con una posicion/tamaño de arranque razonable; el usuario lo
// arrastra y renombra despues. Etiqueta es opcional por si se quiere crear
// vacio y completarlo enseguida desde el plano. SalonId es a que salon
// pertenece (el plano de cada salon tiene sus propios carteles).
// Tipo/Variante/Ancho/Alto son opcionales: sin Tipo queda un cartel como
// los de antes (ver Models/ElementoPlano.cs).
public record CrearElementoPlanoRequest(
    string? Etiqueta,
    double PosX,
    double PosY,
    int SalonId,
    string? Tipo = null,
    string? Variante = null,
    double? Ancho = null,
    double? Alto = null
);

// Varias piezas de una vez (ver ElementosPlanoController.CrearLote): arma
// el plano de un salón con un solo pedido. Con Reemplazar, primero se
// quitan todas las piezas que ya tenía ese salón.
public record PiezaLoteRequest(
    string? Etiqueta,
    double PosX,
    double PosY,
    double Ancho,
    double Alto,
    string Tipo,
    string? Variante = null,
    int Rotacion = 0
);

public record CrearLoteElementosRequest(int SalonId, bool Reemplazar, List<PiezaLoteRequest> Piezas);

// Todos los campos opcionales: solo se actualiza lo que viene en el body
// (mover manda PosX/PosY, redimensionar manda Ancho/Alto, editar el texto
// manda Etiqueta).
public record ActualizarElementoPlanoRequest(
    string? Etiqueta,
    double? PosX,
    double? PosY,
    double? Ancho,
    double? Alto,
    string? Tipo = null,
    string? Variante = null,
    int? Rotacion = null
);
