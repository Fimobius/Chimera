"""Use an isolated copy of the installed Bridge's Python service.

The FastAPI app and browser WebSocket protocol are real. The browser is an
in-memory TestClient fixture. Only a health check and a two-route HTTP shim
are exposed to the packaged workbench, on an ephemeral loopback port.
"""
import sys
import os
import threading
from pathlib import Path
from http.server import BaseHTTPRequestHandler, ThreadingHTTPServer
import json
import secrets
import traceback

root = Path.cwd().resolve()
assert root.parent.parent.name == 'testing' and root.name == 'offline_bridge'
assert Path(os.environ['USERPROFILE']).resolve() == root.parent / 'home'
assert Path(os.environ['CODEX_HOME']).resolve() == root.parent / 'home' / '.codex'
assert Path(__file__).resolve() == root / 'offline_bridge.py'
assert not (root / '.env').exists()
private = root.parent.resolve()
generated = root / 'generated'
generated.mkdir()
token = secrets.token_hex(32)
endpoint = '127.0.0.1'


def guard(event, args):
    if event in ('subprocess.Popen', 'os.system', 'os.startfile'):
        raise PermissionError('No external programs for an isolated Bridge')
    if event in ('socket.connect', 'socket.bind') and args[1][0] not in ('127.0.0.1', '::1'):
        raise PermissionError('Loopback only')
    if event == 'socket.getaddrinfo' and args[0] not in ('localhost', '127.0.0.1', '::1'):
        raise PermissionError('No external DNS')
    if event == 'open' and isinstance(args[0], str):
        name, _, flags = args
        path = Path(name).absolute()
        if 'DSH+Gemini' in str(path) and 'runtime' not in path.parts:
            raise PermissionError('Original Bridge files are not inputs')
        if flags & (os.O_WRONLY | os.O_RDWR | os.O_CREAT | os.O_TRUNC):
            if not path.resolve().is_relative_to(private) and name.lower() != 'nul':
                raise PermissionError('Only disposable files may be written')


sys.addaudithook(guard)
sys.path.insert(0, str(root))
from fastapi.testclient import TestClient
from config import BridgeSettings
from server import create_app
from version import APP_VERSION

out = root / 'events.jsonl'
err = root / 'failure.txt'


def log(data):
    with out.open('a', encoding='utf8') as file:
        file.write(json.dumps(data, ensure_ascii=False) + '\n')


def failed():
    err.write_text(traceback.format_exc().replace(token, '<test key>'), encoding='utf8')


class Shim(BaseHTTPRequestHandler):
    def log_message(self, *args):
        pass

    def emit(self, r):
        self.send_response(r.status_code)
        for name in ('content-type', 'x-bridge-session-id'):
            if name in r.headers:
                self.send_header(name, r.headers[name])
        self.send_header('Content-Length', str(len(r.content)))
        self.end_headers()
        self.wfile.write(r.content)

    def do_GET(self):
        if self.path != '/health':
            return self.send_error(404)
        self.emit(client.get('/health'))

    def do_POST(self):
        if self.path != '/v1/chat/completions' or self.headers.get('Authorization') != 'Bearer ' + token:
            return self.send_error(403)
        try:
            size = int(self.headers['Content-Length'])
            assert 0 < size < 1000000
            raw = self.rfile.read(size)
            assert token.encode() not in raw
            data = json.loads(raw)
            thread = self.headers['X-Thread-Id']
            assert thread and thread == self.headers['X-Session-Id']
            headers = {k: self.headers[k] for k in ('X-Thread-Id', 'X-Session-Id', 'Authorization', 'Content-Type')}
            r = client.post(self.path, content=raw, headers=headers)
            log({'type': 'route', 'status': r.status_code, 'thread': thread,
                 'reply': r.headers.get('X-Bridge-Session-Id'), 'model': data['model'],
                 'last': data['messages'][-1]['role'],
                 'finish': [c.get('finish_reason') for line in r.text.splitlines() if line.startswith('data: {')
                            for c in json.loads(line[5:]).get('choices', []) if c.get('finish_reason')]})
            if r.status_code != 200:
                raise ValueError(str(r.status_code) + ' ' + r.text[:400])
            self.emit(r)
        except Exception:
            failed()
            self.send_error(500)


def browser():
    # Stand in for the WebSocket extension. The tab URL below is synthetic,
    # used only as in-memory metadata. No browser or Google account is opened.
    responses = [
        '从隔离网页返回甲组记录。',
        '从隔离网页返回乙组记录。',
        '```codex_tool_call\n{"name":"write","arguments":{"file_path":"模拟样本.txt","content":"第十七号样本已保存。"}}\n```',
        '已收到你允许回传的写入结果。',
        '```codex_tool_call\n{"name":"read","arguments":{"file_path":"模拟样本.txt"}}\n```',
    ]
    chunks = {}
    try:
        for i, reply in enumerate(responses, 1):
            while True:
                packet = ws.receive_json()
                if packet['type'] == 'execute_prompt_chunk':
                    chunks[packet['chunk_index']] = packet['data']
                if packet['type'] == 'execute_prompt':
                    break
            prompt = ''.join(chunks[k] for k in sorted(chunks)) if packet.get('chunked') else packet['prompt']
            chunks.clear()
            assert token not in prompt
            log({'type': 'web', 'n': i, 'reset': packet.get('reset_chat'), 'model': packet.get('target_model'),
                 'marker': ['甲组测试', '乙组测试', '保存第十七号', '', '请读取'][i-1] in prompt})
            result = client.post('/api/bridge/callback', json={
                'client_id': 'isolated-browser', 'request_id': packet['request_id'], 'reply': reply,
                'source': 'chimera_offline', 'active_model': '4 Carbon'})
            assert result.status_code == 200, result.status_code
    except Exception:
        if not closing.is_set():
            failed()


closing = threading.Event()
with ThreadingHTTPServer((endpoint, 0), Shim) as server:
    port = server.server_port
    app = create_app(BridgeSettings(api_key=token, port=port, auto_export_extension=False, auto_update=False,
                                   auto_spawn_tabs=False, request_timeout_seconds=22.0, queue_timeout_seconds=5.0,
                                   generated_dir=str(generated), session_archive_path=str(generated / 'archive.json'),
                                   response_store_dir=str(generated / 'responses')))
    with TestClient(app, base_url='http://127.0.0.1:' + str(port)) as client:
        with client.websocket_connect('/ws/browser?client_id=isolated-browser') as ws:
            ws.receive_json()
            ws.send_json({'type': 'tab_status', 'ready': True, 'tab_id': 801,
                          'tab_url': 'https://vertexaisearch.cloud.google.com/u/3/home/cid/fixture/r/session/1000000000000000001?hl=en_US'})
            ws.receive_json()
            ready = client.get('/health').json()
            assert ready.get('browser_connected') is True and ready.get('status') == 'ok'
            threading.Thread(target=browser, daemon=True).start()
            threading.Thread(target=server.serve_forever, daemon=True).start()
            # This generated key belongs solely to this private fixture.
            (root / 'ready.json').write_text(json.dumps({'port': port, 'key': token, 'version': APP_VERSION}), encoding='utf8')
            sys.stdin.readline()
            closing.set()
            server.shutdown()
