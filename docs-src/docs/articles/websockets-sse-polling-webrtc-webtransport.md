---
title: WebSockets vs Server-Sent-Events vs Long-Polling vs WebRTC vs WebTransport
slug: websockets-sse-polling-webrtc-webtransport.html
description: Compare WebSockets, Server-Sent Events, Long-Polling, WebRTC, and WebTransport. See how each one works, where its limits are, and which one fits your app.
image: /headers/websockets-sse-polling-webrtc-webtransport.jpg
---

import {Faq, FaqItem} from '@site/src/components/faq';

# WebSockets vs Server-Sent-Events vs Long-Polling vs WebRTC vs WebTransport

A realtime web application has to send events from the server to the client. Over the years, several methods were built for that. At first, [long-polling](#what-is-long-polling) was the only option. Then came [WebSockets](#what-are-websockets) for communication in both directions, and [Server-Sent Events (SSE)](#what-are-server-sent-events) as a simpler method for one-way messages from the server to the client. [WebTransport](#what-is-the-webtransport-api) is the newest one and runs on HTTP/3. For some use cases, [WebRTC](#what-is-webrtc) is also an option.

This article compares **WebSockets, Server-Sent Events, Long-Polling, WebRTC, and WebTransport**. It explains how each one works, shows the limits that you will hit in production, and gives a recommendation for each use case. It is a condensed summary of my gathered experience when I implemented the [RxDB Sync Engine](../replication.md) to be compatible with various backend technologies.

<RxdbLogo alt="JavaScript Database" />

## Quick Comparison

| | Long-Polling | WebSockets | Server-Sent Events | WebTransport | WebRTC |
|:--- |:--- |:--- |:--- |:--- |:--- |
| **Direction** | Server to client | Both | Server to client | Both | Both, between peers |
| **Runs on** | HTTP requests | TCP, after an HTTP upgrade | One HTTP response | HTTP/3 (QUIC) | UDP, needs a signaling server |
| **Reconnects by itself** | ❌ | ❌ | ✅ | ❌ | ❌ |
| **Binary data** | ✅ | ✅ | ❌ Text only | ✅ | ✅ |
| **Unreliable (lossy) messages** | ❌ | ❌ | ❌ | ✅ | ✅ |
| **Browser support** | All | All | All | All major browsers since March 2026 | All |
| **Use it for** | Fallback | Chats, games, collaboration | Feeds, notifications, sync streams | Low-latency streams, when your stack supports HTTP/3 | Peer-to-peer data, audio, video |

The short answer for most apps: use Server-Sent Events when only the server sends events, and WebSockets when both sides send many messages.

## The Technologies

### What is Long Polling?

Long polling was the first "hack" to enable a server-client messaging method that can be used in browsers over HTTP. The technique emulates server push communications with normal XHR requests. With traditional polling, the client asks the server at regular intervals and gets an answer each time, also when there is nothing new. With long polling, the server keeps the request open until new data is available. Once the server has new information, it sends the response to the client, and the connection is closed. Directly after that, the client starts a new request, and the process repeats.

This brings updates to the client faster and with fewer requests than traditional polling. But it still has a delay on each reconnect, and it is less efficient than the other technologies.

```js
// long-polling in a JavaScript client
function longPoll() {
    fetch('http://example.com/poll')
        .then(response => response.json())
        .then(data => {
            console.log("Received data:", data);
            longPoll(); // Immediately establish a new long polling request
        })
        .catch(error => {
            /**
             * Errors can appear in normal conditions when a 
             * connection timeout is reached or when the client goes offline.
             * On errors we just restart the polling after some delay.
             */
            setTimeout(longPoll, 10000);
        });
}
longPoll(); // Initiate the long polling
```

Implementing long-polling on the client side is simple, as shown in the code above. On the backend it is harder. The server has to ensure that the client receives all events and does not miss updates while it is reconnecting.

### What are WebSockets?

[WebSockets](https://developer.mozilla.org/en-US/docs/Web/API/WebSocket) provide a full-duplex communication channel over a single, long-lived connection between the client and the server. Once the connection is established, both sides can send data at any time without the overhead of an HTTP request-response cycle. This makes WebSockets a good fit for live chats, games, or trading platforms, where the latency has to be low and many messages are sent.

```js
// WebSocket in a JavaScript client
const socket = new WebSocket('ws://example.com');

socket.onopen = function(event) {
  console.log('Connection established');
  // Sending a message to the server
  socket.send('Hello Server!');
};

socket.onmessage = function(event) {
  console.log('Message from server:', event.data);
};
```

The basics of the WebSocket API are easy to use. In production it is more complex. A socket can lose its connection and has to be re-created by your code. Detecting if a connection is still usable is tricky. Mostly you would add a [ping-and-pong](https://developer.mozilla.org/en-US/docs/Web/API/WebSockets_API/Writing_WebSocket_servers#pings_and_pongs_the_heartbeat_of_websockets) heartbeat to ensure that the open connection is not closed.
This complexity is why most people use a library on top of WebSockets like [Socket.IO](https://socket.io/) which handles all these cases and provides a fallback to long-polling if required.

### What are Server-Sent-Events?

Server-Sent Events (SSE) provide a standard way to push server updates to the client over HTTP. In contrast to WebSockets, SSE is made for one-way communication from the server to the client. This fits live news feeds, sports scores, or any situation where the client has to be updated in realtime without sending data to the server.

You can think of Server-Sent-Events as a single HTTP request where the backend does not send the whole body at once. Instead it keeps the connection open and trickles the answer by sending a single line each time an event has to be sent to the client.

On the client side you create an [EventSource](https://developer.mozilla.org/en-US/docs/Web/API/EventSource) instance with the URL of the endpoint and attach an event handler to it.

```js
// Connecting to the server-side event stream
const evtSource = new EventSource("https://example.com/events");

// Handling generic message events
evtSource.onmessage = event => {
    console.log('got message: ' + event.data);
};
```

In contrast to WebSockets, an EventSource will automatically reconnect on connection loss.

On the server side, your script must set the `Content-Type` header to `text/event-stream` and format each message according to the [SSE specification](https://html.spec.whatwg.org/multipage/server-sent-events.html). A message can have an event type, a data payload, and optional fields like an event ID and a retry timing.

Here is a simple SSE endpoint in a Node.js Express app:

```ts
import express from 'express';
const app = express();
const PORT = process.env.PORT || 3000;

app.get('/events', (req, res) => {
    res.writeHead(200, {
        'Content-Type': 'text/event-stream',
        'Cache-Control': 'no-cache',
        'Connection': 'keep-alive',
    });

    const sendEvent = (data) => {
        // all message lines must be prefixed with 'data: '
        const formattedData = `data: ${JSON.stringify(data)}\n\n`;
        res.write(formattedData);
    };

    // Send an event every 2 seconds
    const intervalId = setInterval(() => {
        const message = {
            time: new Date().toTimeString(),
            message: 'Hello from the server!',
        };
        sendEvent(message);
    }, 2000);

    // Clean up when the connection is closed
    req.on('close', () => {
        clearInterval(intervalId);
        res.end();
    });
});
app.listen(PORT, () => console.log(`Server running on http://localhost:${PORT}`));
```

### What is the WebTransport API?

[WebTransport](https://developer.mozilla.org/en-US/docs/Web/API/WebTransport) is an API for low-latency communication between web clients and servers. It runs on the [HTTP/3 QUIC protocol](https://en.wikipedia.org/wiki/HTTP/3). With it you can send data over multiple streams, in a reliable or an unreliable manner, and the data can arrive out of order. This is useful for games, live streaming, and collaborative platforms.

When this article was first written in March 2024, WebTransport did not work in Safari. This has changed. According to MDN, WebTransport is "Baseline 2026 Newly available" and works across the latest browser versions since March 2026. Older devices and browsers do not have it, so you still need a fallback.

The server side is the harder part. WebTransport needs an HTTP/3 server, and Node.js has no built-in WebTransport server (checked on December 10, 2026). The API is also complex to use directly. It is something where people build libraries on top, not something that you use directly in the source code of an application.

### What is WebRTC?

[WebRTC](https://webrtc.org/) (Web Real-Time Communication) is an open-source project and API standard for realtime communication directly between browsers and mobile applications. It supports peer-to-peer connections for audio, video, and data. [WebRTC](../replication-webrtc.md) is designed to work through NATs and firewalls, with protocols like ICE, STUN, and TURN to establish a connection between peers.

WebRTC is made for client-client interactions. It could also be used for server-client communication where the server acts as one more client. This only makes sense for niche use cases, which is why WebRTC is ignored as an option for server-client events in the following.

The problem is that for WebRTC to work, you need a signaling server anyway, which would then again run over WebSockets, SSE, or WebTransport. This defeats the purpose of using WebRTC as a replacement for these technologies.

## Limitations of the Technologies

### Sending Data in Both Directions

Only WebSockets and WebTransport allow to send data in both directions so that you can receive server-data and send client-data over the same connection.

It would also be possible with **Long-Polling** in theory, but it is not recommended. Sending "new" data to an existing long-polling connection would require an additional HTTP request anyway. So instead you send the data from the client to the server with a normal HTTP request and do not interrupt the long-polling connection.

**Server-Sent-Events** do not support sending any additional data to the server. You can only do the initial request, and even there you cannot send POST-like data in the HTTP body with the native [EventSource API](https://developer.mozilla.org/en-US/docs/Web/API/EventSource). Instead you have to put all data into the URL parameters, which is a bad practice for security because credentials might leak into server logs, proxies, and caches. To fix this problem, [RxDB](https://rxdb.info/) for example uses the [eventsource polyfill](https://github.com/EventSource/eventsource) instead of the native `EventSource API`. This library adds functionality like sending **custom HTTP headers**. There is also [this library](https://github.com/Azure/fetch-event-source) from Microsoft which allows to send body data and use `POST` requests instead of `GET`.

### 6-Requests per Domain Limit

Most browsers allow six HTTP/1.1 connections per domain, which limits the usability of all steady server-to-client messaging methods. [MDN](https://developer.mozilla.org/en-US/docs/Web/API/Server-sent_events/Using_server-sent_events) describes it for SSE like this:

> When not used over HTTP/2, SSE suffers from a limitation to the maximum number of open connections, which can be especially painful when opening multiple tabs, as the limit is per browser and is set to a very low number (6).

The limit is shared across browser tabs. When you open the same page in multiple tabs, they have to share the pool of six connections with each other. This limitation comes from the HTTP/1.1 RFC, which even defines a lower number of only two connections.

> Quote From [RFC 2616 - Section 8.1.4](https://www.w3.org/Protocols/rfc2616/rfc2616-sec8.html#sec8.1.4): "Clients that use persistent connections SHOULD limit the number of simultaneous connections that they maintain to a given server. A single-user client SHOULD NOT maintain more than **2 connections** with any server or proxy. A proxy SHOULD use up to 2*N connections to another server or proxy, where N is the number of simultaneously active users. These guidelines are intended to improve HTTP response times and avoid congestion."

That policy makes sense to prevent website owners from using their visitors to DDoS other websites. But it is a big problem when multiple connections are required for legitimate use cases. To work around the limitation you have to use HTTP/2 or HTTP/3. Then the browser only opens a single connection per domain and uses multiplexing to run all data through it. This does not give you an infinite amount of parallel streams. There is a [SETTINGS_MAX_CONCURRENT_STREAMS](https://www.rfc-editor.org/rfc/rfc7540#section-6.5.2) setting which limits them, and the default is 100 concurrent streams for most configurations.

In theory the connection limit could also be increased by the browser, at least for specific APIs like EventSource. But the issues have been marked as "won't fix" by [Chromium](https://issues.chromium.org/issues/40329530) and [Firefox](https://bugzilla.mozilla.org/show_bug.cgi?id=906896).

:::note Lower the amount of connections in Browser Apps
When you build a browser application, you have to assume that your users will use the app not only once, but in multiple browser tabs in parallel.
By default you likely will open one server-stream-connection per tab which is often not necessary at all. Instead you open only a single connection and share it between tabs, no matter how many tabs are open. [RxDB](https://rxdb.info/) does that with the [LeaderElection](../leader-election.md) from the [broadcast-channel npm package](https://github.com/pubkey/broadcast-channel) to only have one stream of replication between server and clients. You can use that package standalone (without RxDB) for any type of application.
:::

### Connections Are Not Kept Open on Mobile Apps

On Android and iOS, keeping a connection open is a challenge. Mobile operating systems move applications into the background after a period of inactivity, which closes all open connections. This is part of the resource management of the operating system to save battery. As a result, developers often rely on **mobile push notifications** to send data from the server to the client. A push notification tells the application that there is new data, without the need for a persistent open connection.

### Proxies and Firewalls

From consulting many [RxDB](https://rxdb.info/) users, it was shown that in enterprise environments (aka "at work") it is often hard to implement a WebSocket server into the infrastructure because many proxies and firewalls block non-HTTP connections. Server-Sent-Events are easier to integrate there because they are plain HTTP. Long-polling also uses only plain HTTP requests and might be an option.

<RxdbLogo alt="JavaScript Database" />

## Performance Comparison

A direct comparison of WebSockets, Server-Sent Events, Long-Polling, and WebTransport has to look at latency, throughput, server load, and scalability.

First lets look at the raw numbers. A good performance comparison can be found in [this repo](https://github.com/Sh3b0/realtime-web?tab=readme-ov-file#demos) which tests the message times in a [Go](https://go.dev/) server implementation. Here we can see that the performance of WebSockets, WebRTC, and WebTransport is comparable:

<center>
    <a href="https://github.com/Sh3b0/realtime-web?tab=readme-ov-file#demos" target="_blank">
        <img src="../files/websocket-webrtc-webtransport-performance.png" alt="WebSocket WebRTC WebTransport Performance" width="360" height="221" loading="lazy" />
    </a>
</center>

:::note
These numbers are from March 2024. WebTransport is based on the newer HTTP/3 protocol, and implementations might have been optimized since then. WebTransport is also optimized to use less power, which is not tested here.
:::

Lets also compare the latency, the throughput, and the scalability:

### Latency
- **WebSockets**: Has the lowest latency because of its full-duplex communication over a single, persistent connection.
- **Server-Sent Events**: Also has a low latency for server-to-client messages, but it cannot send messages back to the server without additional HTTP requests.
- **Long-Polling**: Has a higher latency because it needs a new HTTP request after each message. It can also happen that the server wants to send an event while the client is still opening the next request. In these cases the latency is much larger.
- **WebTransport**: Has a low latency similar to WebSockets, and HTTP/3 adds better multiplexing and congestion control.

### Throughput
- **WebSockets**: Capable of high throughput because of its persistent connection. But the throughput can suffer from [backpressure](https://chromestatus.com/feature/5189728691290112) where the client cannot process data as fast as the server sends it.
- **Server-Sent Events**: Efficient for broadcasting messages to many clients with less overhead than WebSockets.
- **Long-Polling**: Has a lower throughput because requests are opened and closed all the time, which also costs more server resources.
- **WebTransport**: Supports high throughput for unidirectional and bidirectional streams within a single connection, which helps when you need multiple streams.

### Scalability and Server Load
- **WebSockets**: Keeping many WebSocket connections open increases the server load, which can limit the scalability for applications with many users.
- **Server-Sent Events**: Scales better when you mostly need updates from the server to the client. It has less connection overhead than WebSockets because it uses "normal" HTTP requests without things like the [protocol upgrade](https://developer.mozilla.org/en-US/docs/Web/HTTP/Protocol_upgrade_mechanism) that WebSockets have to run.
- **Long-Polling**: Scales the worst because of the load from opening requests all the time. Use it only as a fallback.
- **WebTransport**: Is designed to scale well and uses the efficient connection and stream handling of HTTP/3.

## Recommendations and Use-Case Suitability

| Use case | Recommendation |
|:--- |:--- |
| Notifications, feeds, dashboards, stock tickers | Server-Sent Events |
| Streaming changes to a client-side database | Server-Sent Events, with normal HTTP requests for writes |
| Chat, multiplayer games, collaborative editing | WebSockets |
| Enterprise networks with strict proxies | Server-Sent Events or Long-Polling |
| Audio, video, or data directly between users | WebRTC |
| Low latency with lossy messages, for example game state | WebTransport, with a WebSocket fallback |
| Old infrastructure where nothing else works | Long-Polling |

**Server-Sent Events** are the easiest option to implement. They use the same HTTP/S protocol as normal web requests, which avoids problems with corporate firewalls. They are easy to integrate into Node.js and other server frameworks. Use them when the server sends frequent updates to the client.

**WebSockets** are the right choice when both sides send messages all the time, like in browser games, chat applications, and collaborative tools.

**WebTransport** works in all major browsers since March 2026, so the browser side is no longer the blocker. The server side still is. You need an HTTP/3 server and a WebTransport implementation for your backend, and Node.js does not ship one. [nginx](https://nginx.org/en/docs/quic.html) supports HTTP/3 since version 1.25. Use WebTransport when you need unreliable messages or multiple streams, and keep a fallback for older clients.

**Long-Polling** was once the common technique and is now outdated. It is inefficient because of the overhead of repeated HTTP requests. Use it only as a fallback when WebSockets and SSE do not work in your environment.

## Known Problems

For all of the realtime streaming technologies, there are known problems. When you build anything on top of them, keep these in mind.

### A Client Can Miss Events When Reconnecting

When a client is connecting, reconnecting, or offline, it can miss events that happened on the server but could not be streamed to the client.
These missed events are not relevant when the server streams the full content each time anyway, like on a live updating stock ticker.
But when the backend streams partial results, you have to account for missed events. Fixing that on the backend scales badly because the backend would have to remember for each client which events have been sent already. Instead this should be implemented with client side logic.

The [RxDB Sync Engine](../replication.md) for example uses two modes of operation for that. One is the [checkpoint iteration mode](../replication.md#checkpoint-iteration) where normal HTTP requests are used to iterate over backend data, until the client is in sync again. Then it switches to [event observation mode](../replication.md#event-observation) where updates from the realtime stream keep the client in sync. Whenever a client disconnects or has any error, the replication switches to checkpoint iteration mode until the client is in sync again. This method accounts for missed events and ensures that clients can always sync to the exact equal state of the server.

### Company Firewalls Can Cause Problems

There are many known problems with company infrastructure when using any of the streaming technologies. Proxies and firewalls can block traffic or unintentionally break requests and responses. Whenever you implement a realtime app in such an infrastructure, first test if the technology itself works for you.

## You Do Not Have to Build the Sync Yourself

A stream of events is only the transport. As soon as your app has to keep data in sync, you also need reconnect handling, missed-event recovery, [conflict handling](../transactions-conflicts-revisions.md), and offline support on top of it.

[RxDB](https://rxdb.info/) is a local-first database for JavaScript that has this built in. Your app reads and writes to a database on the device, and the [Sync Engine](../replication.md) replicates with your backend over the transport that you choose:

- **Server-Sent Events or Long-Polling** with the [HTTP replication](../replication-http.md), where you pass any event stream as `pull.stream$`.
- **WebSockets** with the [WebSocket replication](../replication-websocket.md) or the [GraphQL replication](../replication-graphql.md).
- **WebRTC** with the [WebRTC replication](../replication-webrtc.md) for peer-to-peer sync without a central database server.

```ts
import { replicateRxCollection } from 'rxdb/plugins/replication';
import { Subject } from 'rxjs';

const pullStream$ = new Subject();
const eventSource = new EventSource('https://example.com/pullStream');
eventSource.onmessage = event => pullStream$.next(JSON.parse(event.data));
// when the connection was lost, tell the replication to catch up
eventSource.onerror = () => pullStream$.next('RESYNC');

const replicationState = replicateRxCollection({
    collection: db.todos,
    replicationIdentifier: 'my-http-replication',
    pull: {
        handler: pullHandler,
        stream$: pullStream$.asObservable()
    },
    push: {
        handler: pushHandler
    }
});
```

The `pullHandler` and `pushHandler` are two functions that call your HTTP endpoints. The [HTTP replication guide](../replication-http.md) shows them step by step.

## FAQ

<Faq>
<FaqItem question="What is the best alternative to WebSockets?">

For messages from the server to the client, Server-Sent Events are the best alternative. They run over plain HTTP, reconnect by themselves, and pass through proxies that block WebSockets. For communication in both directions with low latency, WebTransport is the alternative, and it works in all major browsers since March 2026. For data directly between users, use WebRTC.

</FaqItem>
<FaqItem question="What is the best alternative to long polling?">

[Server-Sent Events](#what-are-server-sent-events) are the best alternative to long polling when only the server sends events. They use one open HTTP response where long polling needs a new request after each event, they reconnect by themselves, and they pass through the same proxies and firewalls. When the client also sends many messages, like in a realtime chat, use [WebSockets](#what-are-websockets). Keep long polling only as a fallback for environments where both do not work.

</FaqItem>
<FaqItem question="What is the modern way to push messages from the server to the browser?">

Use Server-Sent Events for one-way messages from the server to the browser. The browser opens the stream with the `EventSource` API, the server writes events into one HTTP response, and the browser reconnects by itself when the connection drops. When the browser has to send many messages back, use WebSockets. [WebTransport](#what-is-the-webtransport-api) is the newest option and requires an HTTP/3 server.

</FaqItem>
<FaqItem question="Should I use Server-Sent Events or WebSockets?">

Use Server-Sent Events when only the server sends events and the client sends data with normal HTTP requests. Use WebSockets when both sides send many messages and the latency of each client message matters, like in a chat or a game.

</FaqItem>
<FaqItem question="What are the differences between long polling and traditional polling in web development?">

Traditional polling forces the client to ask the server for updates at fixed intervals. The server responds immediately even when no new data exists. This wastes bandwidth and increases the server load. With long polling, the server holds the request open until it has new information to send. Then it responds and the client immediately opens a new request. Long polling needs fewer requests and brings updates faster than traditional polling.

</FaqItem>
<FaqItem question="Are server-sent events or WebSockets suitable for offline notifications?">

No. Server-Sent Events (SSE) and [WebSockets](#what-are-websockets) need an open connection, and the connection drops when the device goes offline or the app is moved to the background. To show notifications in that state, you have to use the push notifications of the operating system or the Push API of a Service Worker in the browser.

</FaqItem>
<FaqItem question="Is WebRTC faster than WebSockets for peer-to-peer applications?">

For peer-to-peer applications, [WebRTC](../replication-webrtc.md) can have a lower latency because the data flows directly between the clients and not through a central server. But WebRTC is complex to set up. It needs a signaling server and STUN and TURN servers to get through NATs and firewalls. For client-server communication, WebSockets are simpler to implement.

</FaqItem>
<FaqItem question="Can I use WebTransport in production?">

In the browser, yes. MDN lists WebTransport as newly available across the latest browser versions since March 2026. On the server you need HTTP/3 and a WebTransport implementation for your backend, which is still the harder part. Keep a WebSocket fallback for older browsers.

</FaqItem>
</Faq>

## Follow Up

- Check out the [hackernews discussion of this article](https://news.ycombinator.com/item?id=39745993)
- Share/Like my [announcement tweet](https://twitter.com/rxdbjs/status/1769507055298064818)
- Learn how to use Server-Sent-Events to [replicate a client side RxDB database with your backend](../replication-http.md#implement-the-pullstream-endpoint).
- Learn how to use RxDB with the [RxDB Quickstart](../quickstart.md)
- Check out the [RxDB github repo](https://github.com/pubkey/rxdb) and leave a star ⭐
