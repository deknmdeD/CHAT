"use strict";

self.addEventListener("push", function (event) {
  event.waitUntil((async function () {
    var data = {};
    try { data = event.data ? event.data.json() : {}; } catch (e) {
      try { data = { body: event.data ? event.data.text() : "" }; } catch (_) {}
    }
    var title = data.title || "Новое сообщение";
    var options = {
      body: data.body || "У вас новое сообщение",
      icon: "/icon-192.png",
      badge: "/icon-192.png",
      tag: "chat-" + String(data.sentAt || Date.now()),
      renotify: true,
      requireInteraction: false,
      data: { url: data.url || "/" },
      timestamp: Number(data.sentAt) || Date.now()
    };
    await self.registration.showNotification(title, options);
  })());
});

self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = new URL(
    (event.notification.data && event.notification.data.url) || "/",
    self.location.origin
  ).href;
  event.waitUntil((async function () {
    var windows = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (var i = 0; i < windows.length; i++) {
      var client = windows[i];
      if ("focus" in client) {
        await client.focus();
        if (client.url !== target && "navigate" in client) await client.navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});

self.addEventListener("notificationclose", function () {});
