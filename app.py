import socket
import threading
from concurrent.futures import ThreadPoolExecutor
from flask import Flask, render_template, request, jsonify, Response, stream_with_context
import json

app = Flask(__name__, static_folder='static', static_url_path='')

COMMON_PORTS = {
    21: 'FTP', 22: 'SSH', 23: 'Telnet', 25: 'SMTP', 53: 'DNS', 
    80: 'HTTP', 443: 'HTTPS', 3306: 'MySQL', 3389: 'RDP', 8080: 'HTTP-Alt'
}

def get_service_name(port):
    return COMMON_PORTS.get(port, 'Unknown')

def scan_port(target, port, timeout=2):
    try:
        with socket.socket(socket.AF_INET, socket.SOCK_STREAM) as s:
            s.settimeout(timeout)
            result = s.connect_ex((target, port))
            if result == 0:
                try:
                    service = socket.getservbyport(port)
                except:
                    service = get_service_name(port)
                return {'port': port, 'status': 'open', 'service': service}
            else:
                return {'port': port, 'status': 'closed', 'service': get_service_name(port)}
    except Exception as e:
        return {'port': port, 'status': 'error', 'error': str(e)}

@app.route('/')
def index():
    return app.send_static_file('index.html')

@app.route('/api/scan')
def scan():
    target = request.args.get('target')
    scan_type = request.args.get('type')
    start_port = request.args.get('start')
    end_port = request.args.get('end')

    if not target:
        return jsonify({'error': 'Target is required'}), 400

    ports_to_scan = []
    if scan_type == 'quick':
        # Top 100 ports is a bit loose definition, we'll stick to the common ones + some range for demo
        # or actually just the requested common list + popular ones. 
        # For simplicity in "quick", let's do the COMMON_PORTS list and maybe some others.
        # User request said "Top 100", but listed specific common ports. I'll include the common ones + 1-100.
        ports_to_scan = sorted(list(set(list(range(1, 101)) + list(COMMON_PORTS.keys()))))
    elif scan_type == 'custom':
        if not start_port or not end_port:
             return jsonify({'error': 'Start and End ports required for custom scan'}), 400
        try:
            s = int(start_port)
            e = int(end_port)
            if s < 1 or e > 65535 or s > e:
                return jsonify({'error': 'Invalid port range'}), 400
            # Cap the range to prevent abuse 
            if (e - s) > 500:
                 return jsonify({'error': ' Range too large. Max 500 ports allowed per scan.'}), 400
            ports_to_scan = range(s, e + 1)
        except ValueError:
             return jsonify({'error': 'Ports must be integers'}), 400
    else:
        return jsonify({'error': 'Invalid scan type'}), 400

    def generate_results():
        # Limit concurrency to 50 threads
        with ThreadPoolExecutor(max_workers=50) as executor:
            # We want to yield results as they complete, not in order
            futures = [executor.submit(scan_port, target, port) for port in ports_to_scan]
            for future in futures:
                # Wait for each one (this actually waits in order of submission if we just iterate futures)
                # To get them as they complete we should use as_completed but for streaming updates 
                # strictly ordered by port is also nice UI-wise. 
                # Let's use as_completed for "real-time" feel if some ports hang.
                # BUT, as_completed yields futures.
                pass
            
            # Actually, let's just use map or simple submit.
            # to stream properly we should probably yield json objects.
            from concurrent.futures import as_completed
            for future in as_completed(futures):
                data = future.result()
                yield json.dumps(data) + '\n'

    return Response(stream_with_context(generate_results()), mimetype='application/json')

@app.route('/health')
def health():
    return jsonify({'status': 'ok'})

if __name__ == '__main__':
    app.run(debug=True, port=5059)
