# AlVision · cuerdas de aire

Tendé cuerdas en el aire pellizcando con las dos manos y tocalas con la punta del dedo frente a la cámara. Cada cuerda queda fija en pantalla y suena como una cuerda de guitarra de verdad: el sonido se sintetiza con un modelo físico, no con muestras grabadas.

## Arranque

Requiere Node 20 o más nuevo y un navegador basado en Chromium, Safari 17+ o Firefox. Es solo para computadoras de escritorio o notebooks: en pantallas de móvil se muestra un aviso y la app no arranca.

```bash
npm install
npm run dev
```

Abrí la dirección que muestra la terminal (por defecto `http://localhost:5173`) y elegí **Activar cámara y sonido**. La primera vez el navegador pide permiso para la cámara. En macOS el permiso también se revisa en Ajustes del Sistema › Privacidad y seguridad › Cámara.

`npm run dev` y `npm run build` copian el runtime de MediaPipe y obtienen el modelo de manos en `public/` (desde `~/.cache/alvision/` si ya existe, o desde Google). El video se procesa en tu equipo y no sale de la página.

## Cómo se toca

| Gesto | Acción |
| --- | --- |
| Pellizco índice–pulgar con **las dos manos** a la vez | Tender una cuerda: cada mano sostiene un extremo. Al soltar cualquiera de las dos, queda fija |
| Punta del índice cruzando una cuerda | Pulsarla. Cuanto más rápido el cruce, más fuerte |
| Un pase por varias cuerdas | Rasguear |
| Pellizco sobre un botón de la barra | Pulsar ese botón (o mover el volumen) |

- Para tocar sirve cualquier mano, o las dos a la vez.
- Las líneas casi horizontales o verticales se enderezan solas, y los extremos se alinean con los de otras cuerdas.
- **Guitarra**: las primeras seis cuerdas se afinan Mi La Re Sol Si Mi (E2 A2 D3 G3 B3 E4) en el orden en que se tienden. Hasta 12 cuerdas.
- **Por largo**: como una cuerda real, la altura depende de la longitud, cuantizada a Mi menor pentatónica.
- Las cuerdas se guardan en el navegador y vuelven al recargar.

Mouse y teclado: arrastrar tiende una cuerda, pasar el cursor por encima la toca, clic derecho sobre una cuerda la borra. `Z` o `Borrar` deshace, `V` muestra u oculta el video.

## Cómo funciona

- **Manos**: MediaPipe Hand Landmarker (Tasks Vision) en modo video, dos manos, delegado GPU vía WebGL con respaldo en CPU. Se procesa cada cuadro nuevo de la cámara con `requestVideoFrameCallback`.
- **Estabilidad**: cada punto pasa por un filtro One Euro (suave en reposo, sin retardo en movimientos rápidos). La identidad de cada mano se mantiene entre cuadros y una pérdida breve de detección se tolera sin cortar el trazo.
- **Pellizco**: distancia pulgar–índice en coordenadas 3D del mundo, dividida por el tamaño de la palma. Es independiente de la distancia a la cámara y de la rotación, y usa histéresis con confirmación por cuadros.
- **Pulsación**: detección de cruce con lado registrado por cuerda y zona muerta anti-temblor, así un cruce rápido entre dos cuadros no se pierde y un dedo apoyado sobre la cuerda no repite notas. La velocidad perpendicular define la intensidad y el punto de cruce define el timbre.
- **Sonido**: un AudioWorklet con una guía de onda por cuerda (Karplus-Strong extendido): lectura fraccional para afinación exacta, filtro de pérdidas según la altura, excitación con forma de púa y filtro peine de posición, dos polarizaciones con batido natural, subida de tensión al pulsar fuerte y transitorio de púa. Después pasa por una resonancia de caja, una reverberación de sala por convolución y un limitador.

## Desarrollo

```bash
npm test          # pruebas (síntesis, rasgueo, pellizco, seguimiento, afinación)
npm run typecheck
npm run build     # genera dist/
```

```
src/
  audio/    dsp.ts (modelo físico) · string-bank.worklet.ts · engine.ts (cadena de audio)
  vision/   detector.ts (MediaPipe) · hands.ts (seguimiento y pellizco) · one-euro.ts · camera.ts
  strings/  interaction.ts (tender y pulsar) · model.ts · tuning.ts · geometry.ts
  render/   renderer.ts (cuerdas con vibración modal, manos, vista previa)
  ui/       styles.css
  main.ts
```

La versión anterior en Python (dibujo de formas con PySide6) quedó respaldada en `_backup/alvision-python.tar.gz`, fuera de git.
