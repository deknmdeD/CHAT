"use strict";
self.addEventListener("push", function (event) {
  var data = {};
  try { data = event.data ? event.data.json() : {}; } catch (e) {}
  var title = data.title || "Новое сообщение";
  var options = {
    body: data.body || "У вас новое сообщение",
    icon: "/icon-192.png",
    badge: "/icon-192.png",
    tag: "messenger-new-message",
    renotify: true,
    data: { url: data.url || "/" }
  };
  event.waitUntil(self.registration.showNotification(title, options));
});
self.addEventListener("notificationclick", function (event) {
  event.notification.close();
  var target = new URL((event.notification.data && event.notification.data.url) || "/", self.location.origin).href;
  event.waitUntil((async function () {
    var clientsList = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    for (var i = 0; i < clientsList.length; i++) {
      if ("focus" in clientsList[i]) {
        await clientsList[i].focus();
        if ("navigate" in clientsList[i]) await clientsList[i].navigate(target);
        return;
      }
    }
    if (self.clients.openWindow) await self.clients.openWindow(target);
  })());
});
