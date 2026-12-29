type Interfaces = Record<string, { family: string; internal: boolean; address: string }[] | undefined>;

export function selectLanAddress(interfaces: Interfaces, requested?: string) {
  const entries = Object.entries(interfaces).flatMap(([name, addresses]) => (addresses || [])
    .filter(info => info.family === 'IPv4' && !info.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(info.address))
    .map(info => ({ name, address: info.address })));
  const available = [...new Set(entries.map(info => info.address))];
  const virtual = /vEthernet|Hyper-V|VirtualBox|VMware|WSL|Docker|VPN|Tailscale|ZeroTier|Loopback|^vbox|^virbr|^br-/i;
  const candidates = [...new Set(entries.filter(info => !virtual.test(info.name)).map(info => info.address))];
  const chosen = requested ? (available.includes(requested) ? requested : '') : (candidates.length === 1 ? candidates[0] : '');
  return { chosen, candidates, available };
}
