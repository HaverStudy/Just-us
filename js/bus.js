/* =============================================================================
   3. Bus — 미니 이벤트 버스 (모듈 간 직접 호출 대신 느슨한 결합)
   ============================================================================= */
export const Bus = {
  handlers: {},

  on(event, fn) {
    if (typeof fn !== "function") return () => {};
    if (!this.handlers[event]) this.handlers[event] = [];
    this.handlers[event].push(fn);
    return () => this.off(event, fn);
  },

  off(event, fn) {
    const list = this.handlers[event];
    if (list) this.handlers[event] = list.filter((f) => f !== fn);
  },

  emit(event, payload) {
    const list = this.handlers[event];
    if (!list) return;
    list.slice().forEach((fn) => {
      try {
        fn(payload);
      } catch (err) {
        console.error(`[Bus:${event}]`, err);
      }
    });
  }
};
