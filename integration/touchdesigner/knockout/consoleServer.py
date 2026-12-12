"""
1K Knockout · подключение TouchDesigner к пульту treadmill-challenge по URL.

Заменяет внутренний сервер референс-проекта (`/consoleServer`, объект `live`).
Скрипт `state.py` разработчика TD (Script DAT) работает без правок:
    server = op('/consoleServer').module.live
    s = server.read()          # тот же снимок, что GET BASE/api/state
    server.url                 # адрес пульта

Установка в TD:
  1. Создать Text DAT с именем `consoleServer` в корне проекта (`/consoleServer`) и вставить этот файл.
  2. Указать BASE ниже (или storage проекта: project.storage['KNOCKOUT_BASE']).
  3. Создать Execute DAT, включить Frame Start и вызвать:
        def onFrameStart(frame):
            op('/consoleServer').module.live.tick()
  4. В COOK_TARGETS перечислить DAT/COMP, которые надо перекешировать при новой ревизии
     (по умолчанию Script DAT из референса `/KNOCKOUT_PREVIEW/state`).
  5. (Опционально) в OSC In DAT на адрес `/treadmill/contestChanged` вызвать live.refresh().

HTTP идёт в фоновом потоке, операторы TD трогаются только из tick() в главном потоке.
"""
import json
import threading
import time
import urllib.request

BASE = 'http://127.0.0.1:3001/knockout'
POLL_SECONDS = 0.25
COOK_TARGETS = ['/KNOCKOUT_PREVIEW/state']
TD_TOKEN = ''  # заполнить, если на бэкенде задан TD_CALLBACK_TOKEN


def _base():
    try:
        return (project.storage.get('KNOCKOUT_BASE') or BASE).rstrip('/')  # noqa: F821 (TD global)
    except Exception:
        return BASE.rstrip('/')


class RemoteConsole:
    def __init__(self):
        self.url = _base() + '/'
        self._state = None
        self._fresh = None
        self._rev = None
        self.error = None
        self._lock = threading.Lock()
        self._wake = threading.Event()
        self._thread = threading.Thread(target=self._loop, daemon=True, name='KnockoutRemote')
        self._thread.start()

    # ---- тот же интерфейс, что у Service референса
    def read(self):
        with self._lock:
            if self._state is None and self._fresh is not None:
                self._state = self._fresh
            return self._state or {
                'rev': -1, 'phase': 'registration', 'roster': [], 'matches': [], 'current': None,
                'slot': 0, 'attempt': None, 'overlay': None,
                'activeParticipantId': None, 'nextParticipantId': None,
            }

    # ---- главный поток TD
    def tick(self):
        with self._lock:
            fresh = self._fresh
        # 'board' (М/Ж) flips by time in standby without a new rev, so it is part of the key.
        if fresh is None or (fresh.get('rev'), fresh.get('board')) == self._rev:
            return
        with self._lock:
            self._state = fresh
        self._rev = (fresh.get('rev'), fresh.get('board'))
        for path in COOK_TARGETS:
            target = op(path)  # noqa: F821 (TD global)
            if target is not None:
                target.cook(force=True)

    def refresh(self):
        """Вызвать из OSC `/treadmill/contestChanged` для мгновенного обновления."""
        self._wake.set()

    # ---- вспомогательное
    def _request(self, path, body=None, content_type='application/json'):
        headers = {'Content-Type': content_type}
        if TD_TOKEN:
            headers['X-TD-Token'] = TD_TOKEN
        data = None if body is None else (body if isinstance(body, bytes) else json.dumps(body).encode('utf-8'))
        req = urllib.request.Request(_base() + path, data=data, headers=headers, method='POST' if data is not None else 'GET')
        with urllib.request.urlopen(req, timeout=2) as r:
            raw = r.read()
            return json.loads(raw.decode('utf-8')) if raw else None

    def send_result(self, run_session_id, result_time, distance):
        """Финиш вручную (обычно ExtRun шлёт его сам на штатный /api/run-result)."""
        return self._request('/api/run-result', {'runSessionId': run_session_id, 'resultTime': result_time, 'distance': distance})

    def send_preview(self, top):
        """Отправить кадр (например op('/KNOCKOUT_PREVIEW/out1')) в окно «Большой экран» пульта."""
        return self._request('/api/preview', bytes(top.saveByteArray('.jpg')), 'image/jpeg')

    def _loop(self):
        while True:
            try:
                with urllib.request.urlopen(_base() + '/api/state', timeout=2) as r:
                    snapshot = json.loads(r.read().decode('utf-8'))
                with self._lock:
                    self._fresh = snapshot
                self.error = None
            except Exception as e:  # сеть/бэкенд недоступны — держим последний снимок
                self.error = str(e)
            self._wake.wait(POLL_SECONDS)
            self._wake.clear()


live = RemoteConsole()
