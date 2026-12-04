# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Users

Público general que prueba AlVision como demo en su computadora de escritorio o notebook, frente a la cámara integrada, de cerca. Llega sin instrucciones previas y tiene que entender qué hacer y lograr que suene en el primer minuto.

## Product Purpose

Convertir la cámara en un instrumento: el visitante tiende cuerdas en el aire pellizcando con las dos manos y las toca cruzándolas con la punta del índice. El éxito es que la primera cuerda suene rápido y que el sonido y la respuesta se sientan reales, no de juguete.

## Positioning

Todo corre en el navegador, en el equipo del visitante: seguimiento de manos en GPU y una cuerda sintetizada por modelo físico (no muestras grabadas). La cuerda es un objeto que el visitante construye con su propio cuerpo, no un teclado en pantalla.

## Operating Context

- Navegador de escritorio con cámara; el video de la cámara ocupa toda la pantalla y es el fondo de la interacción.
- Manos frente a la cámara: la interfaz se opera también con gestos (pellizco sobre botones), así que los controles deben leerse y alcanzarse con un cursor de mano poco preciso.
- Se toca con sonido; la latencia y la claridad visual de la cuerda importan más que cualquier adorno.

## Capabilities and Constraints

- Gestos: pellizco con las dos manos a la vez para tender una cuerda (cada mano sostiene un extremo); punta del índice para tocar; pellizco sobre un control para pulsarlo.
- Hasta 12 cuerdas. Afinación "Guitarra" (Mi La Re Sol Si Mi en orden de creación) o "Por largo" (pentatónica, más corta más aguda).
- Controles: afinación, volumen, cambiar cámara, mostrar/ocultar video, deshacer, limpiar. Panel de diagnóstico con la tecla D. Modo mouse como alternativa.
- Solo desktop. En pantallas de móvil no se puede usar: se muestra un aviso de que es solo para computadoras de escritorio.
- El video se procesa localmente y no sale de la página.

## Brand Commitments

- El nombre AlVision se mantiene. Logo y tono de voz son libres.
- Restricción visual explícita del usuario: sin amarillo; el azul es el color principal de la paleta. Diseño moderno y profesional, que no se vea genérico de IA.

## Evidence on Hand

No hay testimonios, métricas, clientes ni prensa. No inventarlos.

## Product Principles

1. La cuerda es la protagonista: todo lo demás se aparta de la imagen de la cámara y de las cuerdas.
2. Entender sin leer: el primer gesto debe ser obvio y dar sonido en segundos.
3. Respuesta inmediata: cada gesto tiene confirmación visual y sonora al instante.
4. Real antes que decorativo: sonido y física verosímiles, sin efectos de relleno.
