document.addEventListener('DOMContentLoaded', () => {
    const startBtn = document.getElementById('start-btn');
    const exportBtn = document.getElementById('export-btn');
    const targetInput = document.getElementById('target');
    const scanTypeSelect = document.getElementById('scan-type');
    const customRangeInputs = document.getElementById('custom-range-inputs');
    const startPortInput = document.getElementById('start-port');
    const endPortInput = document.getElementById('end-port');
    const resultsTableBody = document.querySelector('#results-table tbody');
    const emptyState = document.getElementById('empty-state');
    const loader = document.querySelector('.loader');
    const btnText = document.querySelector('.btn-text');
    const statusText = document.getElementById('status-text');
    const progressBarContainer = document.querySelector('.progress-bar-container');
    const progressBar = document.getElementById('progress-bar');
    const durationBadge = document.getElementById('duration-badge');

    let scanResults = [];
    let isScanning = false;
    let startTime;

    scanTypeSelect.addEventListener('change', () => {
        if (scanTypeSelect.value === 'custom') {
            customRangeInputs.style.display = 'flex';
        } else {
            customRangeInputs.style.display = 'none';
        }
    });

    function isValidIP(ip) {
        // Basic validation for IP or hostname - this is a loose check
        return ip.length > 0 && ip.trim() !== '';
    }

    startBtn.addEventListener('click', async () => {
        if (isScanning) return;

        const target = targetInput.value.trim();
        const type = scanTypeSelect.value;
        const startPort = startPortInput.value;
        const endPort = endPortInput.value;

        if (!isValidIP(target)) {
            alert('Please enter a valid target.');
            return;
        }

        if (type === 'custom') {
            if (!startPort || !endPort || parseInt(startPort) > parseInt(endPort)) {
                alert('Please enter a valid port range.');
                return;
            }
        }

        // Reset UI
        resultsTableBody.innerHTML = '';
        emptyState.style.display = 'none';
        scanResults = [];
        exportBtn.disabled = true;
        isScanning = true;

        // Update Button State
        startBtn.disabled = true;
        loader.style.display = 'inline-block';
        btnText.textContent = 'Scanning...';

        // Status & Progress
        statusText.textContent = 'Scanning...';
        progressBarContainer.style.display = 'block';
        progressBar.style.width = '0%';
        durationBadge.textContent = '';
        startTime = Date.now();

        // Build URL
        let url = `/api/scan?target=${encodeURIComponent(target)}&type=${type}`;
        if (type === 'custom') {
            url += `&start=${startPort}&end=${endPort}`;
        }

        try {
            const response = await fetch(url);
            const reader = response.body.getReader();
            const decoder = new TextDecoder();

            // For rough progress estimation
            let totalPortsEstimate = type === 'quick' ? 100 : (parseInt(endPort) - parseInt(startPort) + 1);
            let processedPorts = 0;

            while (true) {
                const { value, done } = await reader.read();
                if (done) break;

                const chunk = decoder.decode(value, { stream: true });
                const lines = chunk.split('\n'); // Stream sends newline separated JSONs

                for (const line of lines) {
                    if (!line.trim()) continue;
                    try {
                        const data = JSON.parse(line);

                        // Error from backend
                        if (data.error) {
                            console.error(data.error);
                            // If it's a critical error object and not a port result error
                            if (!data.port) {
                                alert(data.error);
                                break;
                            }
                        }

                        addResultToTable(data);
                        scanResults.push(data);

                        processedPorts++;
                        const progress = Math.min((processedPorts / totalPortsEstimate) * 100, 100);
                        progressBar.style.width = `${progress}%`;

                    } catch (e) {
                        console.error('Error parsing JSON chunk', e);
                    }
                }
            }
        } catch (error) {
            console.error('Fetch error:', error);
            alert('Network error occurred during scan.');
        } finally {
            isScanning = false;
            startBtn.disabled = false;
            loader.style.display = 'none';
            btnText.textContent = 'Start Scan';
            statusText.textContent = 'Completed';
            exportBtn.disabled = false;
            progressBar.style.width = '100%';

            const duration = ((Date.now() - startTime) / 1000).toFixed(2);
            durationBadge.textContent = `${duration}s`;
        }
    });

    function addResultToTable(data) {
        const row = document.createElement('tr');
        const statusClass = data.status === 'open' ? 'open' : 'closed';
        const serviceName = data.service || 'Unknown';

        row.innerHTML = `
            <td>${data.port}</td>
            <td>
                <span class="status-indicator ${statusClass}">
                    <span class="dot"></span>
                    ${data.status.toUpperCase()}
                </span>
            </td>
            <td>${serviceName}</td>
        `;

        // Sort: We want to insert in order of port number ideally, but appending is faster. 
        // For now, let's just append. If we wanted sort, we'd need to re-render or insert at correct index.
        // Given streaming nature, results might come out of order due to thread completion time.
        // Let's Insert in order to keep table nice

        // Simple insertion sort logic for DOM
        const rows = Array.from(resultsTableBody.children);
        let inserted = false;
        for (let i = 0; i < rows.length; i++) {
            const rowPort = parseInt(rows[i].cells[0].textContent);
            if (data.port < rowPort) {
                resultsTableBody.insertBefore(row, rows[i]);
                inserted = true;
                break;
            }
        }
        if (!inserted) {
            resultsTableBody.appendChild(row);
        }
    }

    exportBtn.addEventListener('click', () => {
        if (scanResults.length === 0) return;

        const csvContent = [
            ['Port', 'Status', 'Service'],
            ...scanResults.map(r => [r.port, r.status, r.service])
        ].map(e => e.join(',')).join('\n');

        const blob = new Blob([csvContent], { type: 'text/csv;charset=utf-8;' });
        const url = URL.createObjectURL(blob);
        const link = document.createElement('a');
        link.setAttribute('href', url);
        link.setAttribute('download', `scan_results_${new Date().toISOString()}.csv`);
        link.style.visibility = 'hidden';
        document.body.appendChild(link);
        link.click();
        document.body.removeChild(link);
    });
});
