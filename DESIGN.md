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
    fontSize: "clamp(48px, 6.4vw, 88px)"
    fontWeight: 600
    lineHeight: 1.02
    letterSpacing: "-0.035em"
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
    lineHeight: 1.02
    letterSpacing: "-0.035em"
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

Minimalista. La cámara a pantalla completa, en color y apenas oscurecida, es el fondo; las cuerdas dibujadas son el contenido. La interfaz se reduce a la marca y un estado arriba, una sola barra de controles abajo y una pista de texto. Nada de paneles, tarjetas ni decoración. Solo escritorio: en móvil se muestra únicamente el aviso «Solo para computadoras».

## Colors

- **Azul `#2f5ff0`** es el único color de acento: botón principal, estado activo (fondo azul al 20 %), punto de estado en vivo, volumen y cuerda sonando en el canvas. `#8ba6ff` para texto azul sobre oscuro.
- **Rojo `#ff6b6b`** solo para errores y para el hover de Limpiar.
- Neutros: fondo `#08090b`, barra `#0f1115`, texto `#eef0f3`, texto secundario `#a2a8b2`, separadores `rgba(238,240,243,.1)`.
- **Regla sin amarillo:** ningún ámbar ni amarillo en ninguna parte, tampoco en el canvas.

## Typography

Una sola familia, Schibsted Grotesk (autoalojada en `public/fonts`), con cifras tabulares. Titular grande y apretado solo en la intro; todo lo demás en 13–17 px. El monoespaciado queda únicamente para el panel de diagnóstico (tecla D).

## Layout

- Arriba: la marca (isotipo + «AlVision») a la izquierda, estado (punto + texto) a la derecha, 22 × 28 px de margen.
- Abajo: una barra centrada, 24 px del borde: afinación · volumen · cámara/video · deshacer/limpiar · contador. Separadores de 1 px.
- Pista centrada a 92 px del borde inferior, texto con sombra para leerse sobre el video.
- Intro: texto alineado a la izquierda sobre la cámara oscurecida, sin tarjeta: titular, tres pasos numerados en azul, botón principal y un enlace secundario.

## Elevation & Depth

Una sola sombra: la de la barra (`0 8px 24px rgba(0,0,0,.4)`). Sin blur de fondo ni vidrio.

## Components

- **Marca:** isotipo «V pulsada» + logotipo «AlVision». El isotipo es una cuerda pulsada que forma una V: dos puntos (las manos) en `#eef0f3`, la cuerda en reposo como línea fina al 35 % y la V en azul `#2f5ff0`. Se define una sola vez como `<symbol id="isotipo">` en `index.html` (20 px en la cabecera) y como `public/favicon.svg`, que se adapta al tema claro u oscuro de la pestaña. El logotipo es texto vivo: Schibsted Grotesk 600, 16 px, interletrado −0.03em.
- **Botón de barra:** 38 px de alto, texto secundario, hover con fondo blanco al 6 %, activo con fondo azul al 20 %. Los controles se pueden pulsar con un pellizco: el hover de mano dibuja un contorno azul de 2 px.
- **Botón principal:** azul sólido, 50 px, radio 8 px.
- **Volumen:** línea de 2 px con relleno azul y tirador blanco de 12 px.
- **Cuerdas (canvas):** alambre de acero `#c4c9d0` que se tiñe de azul al sonar; notas en Schibsted Grotesk 600 12 px.

## Do's and Don'ts

- Do: dejar que la cámara y las cuerdas ocupen la pantalla.
- Do: usar el azul solo para lo activo o lo principal.
- Don't: tarjetas, paneles flotantes, vidrio, degradados o adornos.
- Don't: amarillo o ámbar.
- Don't: movimiento decorativo; solo el fundido de la pista.
