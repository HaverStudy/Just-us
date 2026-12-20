/* =============================================================================
   우리만의 공간 · Our Space — Service Worker (v1.0.5)
   -----------------------------------------------------------------------------
   - 설치 즉시 대기 중인 새 워커를 활성화(skipWaiting)
   - 활성화 즉시 열려 있는 모든 창을 제어(clients.claim)
   - 푸시 알림 수신 시 표시 (앱 접속 중 차단은 서버 active_until로 처리)
   - 푸시 알림 클릭 시 이미 열린 앱 창 포커스 + 탭 이동 메시지 전달
   - 앱이 닫혀 있으면 tab 쿼리를 포함한 URL로 새 창 열기
   ============================================================================= */

self.addEventListener("install", (event) => {
  event.waitUntil(self.skipWaiting());
});

self.addEventListener("activate", (event) => {
  event.waitUntil(self.clients.claim());
});

self.addEventListener("push", (event) => {
  let data = {};
  try {
    data = event.data ? event.data.json() : {};
  } catch (e) {
    data = { body: event.data ? event.data.text() : "" };
  }

  // JSON 루트가 객체가 아닌 경우(예: 문자열/숫자/null)에도 안전하게 동작
  if (!data || typeof data !== "object" || Array.isArray(data)) {
    data = {};
  }

  const title = data.title || "Our Space";
  const options = {
    body: data.body || "새로운 소식이 도착했어요.",
    icon: "./icon-192.png",
    badge: "./icon-192.png",
    data: {
      url: data.url || "./",
      tab: data.tab || ""
    }
  };

  event.waitUntil(self.registration.showNotification(title, options));
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();

  const payload = event.notification.data || {};
  const rawUrl = payload.url || "./";
  const tab = payload.tab || "";

  event.waitUntil((async () => {
    const windowClients = await clients.matchAll({
      type: "window",
      includeUncontrolled: true
    });

    const appClient = windowClients.find((client) => {
      try {
        return new URL(client.url).origin === self.location.origin;
      } catch (e) {
        return false;
      }
    });

    if (appClient) {
      try {
        await appClient.focus();
      } catch (e) {
        // 포커스가 거부되어도 탭 이동 메시지는 전달한다.
      }
      if (tab) {
        appClient.postMessage({ type: "NAVIGATE_TAB", tab });
      }
      return;
    }

    let target;
    try {
      target = new URL(rawUrl, self.registration.scope);
    } catch (e) {
      target = new URL("./", self.registration.scope);
    }
    if (tab) {
      target.searchParams.set("tab", tab);
    }
    await clients.openWindow(target.href);
  })());
});
