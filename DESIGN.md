---
name: AlVision
description: Cuerdas de aire tocadas frente a la cámara. Interfaz mínima: la cámara y las cuerdas son lo único que importa.
colors:
  blue: "#2f5ff0"
  blue-hover: "#2851d9"
  blue-busy: "#2c4bb3"
  white: "#fff"
  blue-ink: "#8ba6ff"
  red: "#ff6b6b"
  bg: "#08090b"
  surface: "#0f1115"
  ink: "#eef0f3"
  ink-2: "#a2a8b2"
  line: "rgba(238, 240, 243, 0.1)"
  wire-steel: "#c4c9d0"
  dot-off: "#4a4f58"
  disabled: "#5c616b"
  track: "#353943"
  camera-shade: "rgba(8, 9, 11, 0.14)"
  shadow: "rgba(0, 0, 0, 0.4)"
  text-shadow: "rgba(0, 0, 0, 0.8)"
typography:
  display:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "clamp(40px, 4.4vw, 60px)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  body:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "17px"
    fontWeight: 400
    lineHeight: 1.5
  lead:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "16px"
    fontWeight: 600
    lineHeight: 1.5
  hint:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "15px"
    fontWeight: 400
    lineHeight: 1.5
  notice:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "clamp(36px, 11vw, 48px)"
    fontWeight: 600
    lineHeight: 1.05
    letterSpacing: "-0.03em"
  control:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "14px"
    fontWeight: 500
    lineHeight: 1.5
  caption:
    fontFamily: "Schibsted Grotesk, Helvetica Neue, sans-serif"
    fontSize: "13px"
    fontWeight: 400
    lineHeight: 1.5
  data:
    fontFamily: "ui-monospace, SF Mono, Menlo, monospace"
    fontSize: "12px"
    fontWeight: 400
    lineHeight: 1.6
rounded:
  control: "6px"
  button: "8px"
  bar: "10px"
---

# Design System: AlVision

## Overview

Minimalista. La cámara a pantalla completa, en color y apenas oscurecida, es el fondo; las cuerdas dibujadas son el contenido. La interfaz se reduce a la marca y un estado arriba, una columna de datos a la derecha, una sola barra de controles abajo y una pista de texto. Tono de instrumento de laboratorio: se muestra lo que el sistema mide, sin tarjetas ni decoración. Solo escritorio: en móvil se muestra únicamente el aviso «Solo para computadoras».

## Colors

- **Azul `#2f5ff0`** es el único color de acento: botón principal, estado activo (fondo azul al 20 %), punto de estado en vivo, volumen y cuerda sonando en el canvas. `#8ba6ff` para texto azul sobre oscuro.
- **Rojo `#ff6b6b`** solo para errores y para el hover de Limpiar.
- Neutros: fondo `#08090b`, barra `#0f1115`, texto `#eef0f3`, texto secundario `#a2a8b2`, separadores `rgba(238,240,243,.1)`.
- **Regla sin amarillo:** ningún ámbar ni amarillo en ninguna parte, tampoco en el canvas.

## Typography

Una sola familia, Schibsted Grotesk (autoalojada en `public/fonts`), con cifras tabulares. Titular grande y apretado solo en la intro; todo lo demás en 13–17 px. El monoespaciado queda únicamente para los valores medidos del panel de datos.

## Layout

- Arriba: «AlVision» a la izquierda, estado (punto + texto) a la derecha, 22 × 28 px de margen.
- Abajo: una barra centrada, 24 px del borde: afinación · volumen · cámara/video · deshacer/limpiar · contador. Separadores de 1 px.
- Derecha: panel de datos de 280 px bajo el estado (64 px del borde superior, 28 px del lateral), alto máximo hasta la barra.
- Pista centrada a 92 px del borde inferior, texto con sombra para leerse sobre el video.
- Intro: tono de herramienta de laboratorio, no de juego. Alineada a la izquierda sobre la cámara oscurecida, sin tarjeta: solo el titular, el botón principal y un enlace secundario. Las instrucciones las da la pista dentro del escenario.

## Elevation & Depth

Una sola sombra, la de las superficies flotantes (barra y panel de datos): `0 8px 24px rgba(0,0,0,.4)`. Sin blur de fondo ni vidrio.

## Components

- **Marca:** solo el logotipo «AlVision», texto vivo en Schibsted Grotesk 600, 16 px, interletrado −0.03em. Sin isotipo en ninguna parte: el favicon es la «A» del logotipo en trazos (tinta oscura o clara según el tema del sistema).
- **Botón de barra:** 38 px de alto, texto secundario, hover con fondo blanco al 6 %, activo con fondo azul al 20 %. Los controles se pueden pulsar con un pellizco: el hover de mano dibuja un contorno azul de 2 px.
- **Botón principal:** azul sólido, 50 px, radio 8 px.
- **Panel de datos:** misma superficie que la barra (`#0f1115`, borde de 1 px, radio 10 px). Grupos Cámara · Detección · Rostro · Manos · Cuerdas · Audio (en modo mouse, Entrada en lugar de cámara, rostro y manos), separados por líneas de 1 px. Título en Schibsted 600 13 px con un dato breve a la derecha; etiquetas en gris 13 px; valores en monoespaciado 12 px con cifras tabulares. Las manos van en una tabla con una columna por mano. Las notas tendidas, en una grilla de 3 columnas que se tiñe de azul al sonar. Azul solo para lo que ocurre ahora (pellizco, cuerda tendiéndose, nota sonando). Se actualiza 10 veces por segundo, no recibe clics y se oculta con la tecla D.
- **Volumen:** línea de 2 px con relleno azul y tirador blanco de 12 px.
- **Retoque de rostro:** siempre activo, sin control. La malla facial de MediaPipe (un cuadro sí y otro no) arma una máscara de piel sin ojos, cejas ni boca; un shader WebGL2 la suaviza con un filtro bilateral, empareja el tono más que la luz (para no dejar piel de plástico), levanta las sombras y devuelve nitidez a ojos y cejas. El pelo oscuro queda fuera por tono. Entra y sale en ~200 ms al ganar o perder la cara; sin WebGL2 se ve la cámara tal cual.
- **Cuerdas (canvas):** alambre de acero `#c4c9d0` que se tiñe de azul al sonar; notas en Schibsted Grotesk 600 12 px.

## Do's and Don'ts

- Do: dejar que la cámara y las cuerdas ocupen la pantalla.
- Do: usar el azul solo para lo activo o lo principal.
- Don't: tarjetas, vidrio, degradados o adornos; el único panel flotante es el de datos.
- Don't: amarillo o ámbar.
- Don't: movimiento decorativo; solo el fundido de la pista.
