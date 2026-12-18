# Orbit Arena

**Shooter de arena multijugador en tiempo real para el navegador.** Pilotas un robot esférico dentro de un anillo suspendido en órbita y peleas contra otros jugadores en partidas cortas de 4 minutos. Sin instalar nada, sin cuentas: entras, eliges tu chasis y juegas.

### ▶ [Jugar ahora en orbit-arena.duckdns.org](https://orbit-arena.duckdns.org)

> Si entras solo, no pasa nada: el servidor completa la sala con bots para que siempre haya contra quién pelear. Si quieres jugar con un amigo, crea una sala privada y compártele el código.

---

## La idea

Orbit Arena es la liga de combate de robots más vista de la órbita baja. Cada partida es un **show televisado**: un ring circular rodeado por una barrera de energía, focos de transmisión, barriles de plasma que caen al escenario y un marcador en vivo. El tono no es el de una guerra oscura, sino el de un deporte extremo donde cada baja, explosión y racha está pensada para el espectáculo.

Lo que lo hace distinto de un shooter común es que **todo es física**:

- Los robots son cuerpos rígidos con masa e inercia. Chocar contra otro jugador lo empuja de verdad, y un tanque pesado manda a volar a uno liviano.
- Cada disparo tiene **retroceso**: una escopeta o un rifle te empujan hacia atrás, y eso se puede usar para esquivar o reposicionarse.
- La barrera que rodea la arena rebota robots y granadas; nadie se puede escapar, así que el combate siempre se concentra en el centro.
- Las cajas de suministros se rompen y sueltan armas o mejoras; los barriles explotan, hacen daño en área y empujan todo lo que esté cerca.

## Cómo se juega

| Acción | Control |
| :--- | :--- |
| Moverse | `W` `A` `S` `D` |
| Apuntar | Mouse |
| Disparar | Clic izquierdo |
| Habilidad (impulso del Scout) | `Espacio` o clic derecho |
| Ocultar / mostrar HUD | `H` |
| Salir de la partida | `Esc` |

### Tres chasis, tres estilos

| Chasis | Rol | Qué lo hace especial |
| :--- | :--- | :--- |
| **Standard** | Equilibrado | Sin puntos débiles y con tres anclajes para armas. |
| **Scout** | Ágil | Arranca y frena en seco, y tiene un impulso lateral para esquivar. |
| **Heavy** | Tanque | Mucha vida y embestidas que hacen daño extra. Lento, pero difícil de mover. |

### Modos de juego

- **Todos contra todos:** de 2 a 8 pilotos. Gana quien llegue primero a 20 bajas o tenga más puntos cuando se acabe el tiempo.
- **Equipos:** Azul contra Naranja, sin fuego amigo. El primer equipo en llegar a 40 bajas gana.
- **Carrera de armas:** todos empiezan con la pistola y cada baja te sube automáticamente a la siguiente arma (pistola → escopeta → ametralladora → láser → lanzamisiles → sierra circular). Gana el primero que consiga una baja con la sierra.

### Arsenal y mejoras

Ocho armas con comportamientos distintos: **pistola, escopeta, ametralladora, rifle de precisión, lanzamisiles, lanzagranadas** (sus proyectiles rebotan en la barrera), **cañón láser** (rayo continuo que se sobrecalienta) y **sierra circular** (cuerpo a cuerpo; hace más daño cuanto más rápido vas).

Además hay cuatro mejoras temporales: **Reparación**, **Overdrive** (más cadencia y velocidad), **Escudo magnético** y **Multiplicador** de puntos.

### Las reglas del show

- Una baja vale 100 puntos, una asistencia 40, y cada baja seguida sin morir suma un bono por racha.
- Si el reloj llega a `00:00` con empate, se desempata por puntaje, luego por K/D/A y, si sigue igualado, se juegan **30 segundos de muerte súbita**.
- Si alguien se desconecta en un 1 contra 1, tiene 10 segundos para volver; si no, su rival gana por abandono.
- Al terminar, una pantalla de podio muestra el resultado de cada piloto y permite pedir la revancha sin salir de la sala.

---

## Lo técnico, en corto

Detrás de un juego que se ve simple hay un problema clásico de los juegos en red: **¿cómo logras que varios jugadores en distintas conexiones vean lo mismo, sin que nadie pueda hacer trampa y sin que el movimiento se sienta con retraso?**

- **Servidor autoritativo.** El servidor es quien simula la física de verdad (20 veces por segundo) y decide qué pasó. El navegador solo envía intenciones ("me muevo hacia acá, apunto allá, disparo"), así que no hay forma de mentirle al juego desde el cliente.
- **Predicción del lado del cliente.** Tu propio robot responde al instante porque el navegador predice su movimiento con el mismo código de simulación que usa el servidor, y se corrige en silencio cuando llega la respuesta oficial.
- **Interpolación.** Los demás jugadores se dibujan suavemente entre las actualizaciones del servidor, así no se ven saltos aunque la red mande datos solo 20 veces por segundo.
- **Bots con IA.** Cuando una sala está casi vacía, el servidor agrega oponentes controlados por la máquina que esquivan proyectiles, se retiran cuando están débiles, rompen cajas y recogen armas y mejoras.
- **Una sola fuente de verdad.** Todos los números del juego (vida, daño, velocidades, tiempos) viven en un paquete compartido entre cliente y servidor, de modo que balancear el juego nunca rompe la sincronización entre ambos.

### Stack

| Parte | Tecnologías |
| :--- | :--- |
| Lenguaje | TypeScript en todo el proyecto (monorepo con `shared`, `server` y `client`) |
| Servidor | Node.js, [Colyseus](https://colyseus.io/) (salas y sincronización de estado), [Rapier](https://rapier.rs/) 2D (motor de física) |
| Cliente | [PixiJS](https://pixijs.com/) (render 2D con WebGL), Vite, Tailwind CSS, Web Audio |
| Calidad | Tests unitarios + bots "headless" que juegan partidas completas automáticamente para probar modos, desconexiones y desempates |
| Infraestructura | VPS Linux; cada cambio en `main` pasa por GitHub Actions, corre todos los tests y se despliega solo si pasan |

### Cómo se construyó

El proyecto se desarrolló con un flujo de trabajo de **varios agentes de IA coordinados**, cada uno responsable de una parte acotada del código (física, salas y modos, render, interfaz, QA, efectos) y comunicándose a través de contratos compartidos. Mi rol fue el de diseñador y arquitecto: definir el juego, sus reglas y su arquitectura, dividir el trabajo, revisar e integrar cada parte, y probarlo en partidas reales. Ese plan de trabajo está documentado en [AGENTS.md](AGENTS.md) y el diseño completo del juego en [CONTEXT.md](CONTEXT.md).

---

Hecho por **Martín Arriagada**. Si llegaste desde mi portafolio: gracias por pasar, y ojalá te hayas llevado al menos una baja.
