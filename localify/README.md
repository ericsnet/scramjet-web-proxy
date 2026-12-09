# Localify (snapshot)

Copia de la app estática de [ericsnet/Localify](https://github.com/ericsnet/Localify)
en el commit `b6a20eb1de9bd8484f7b2dc569de88d6dc5b32dd`.

- `index.html`: app completa (HTML, CSS y JS).
- `sw.js`: service worker original, conservado como referencia. La página servida
  desde el proxy desactiva su registro para no mezclar cachés con el proxy.

La ruta `/localify/` la sirve `pages.js` (`localifyPage`), inyectando el cristal
de la isla y `island/localify-player.js` en este HTML.
