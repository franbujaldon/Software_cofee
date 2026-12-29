import { test } from 'node:test';
import assert from 'node:assert/strict';
import { selectLanAddress } from '../scripts/lan-addresses.ts';

const address = (ip: string) => ({ family:'IPv4',internal:false,address:ip });
test('inicio para teléfono elige Ethernet y descarta el switch virtual de Hyper-V',()=>{
  const result=selectLanAddress({Ethernet:[address('192.168.100.2')],'vEthernet (Default Switch)':[address('172.22.176.1')]});
  assert.equal(result.chosen,'192.168.100.2');
  assert.deepEqual(result.candidates,['192.168.100.2']);
});
test('si hay dos redes físicas solicita elegir y valida la IP indicada',()=>{
  const networks={Ethernet:[address('192.168.100.2')],'Wi-Fi':[address('192.168.1.10')]};
  assert.equal(selectLanAddress(networks).chosen,'');
  assert.equal(selectLanAddress(networks,'192.168.1.10').chosen,'192.168.1.10');
  assert.equal(selectLanAddress(networks,'192.168.9.99').chosen,'');
});
test('no elige localhost, IPv6 ni una interfaz virtual como única red automática',()=>{
  assert.equal(selectLanAddress({lo:[{...address('127.0.0.1'),internal:true}],Docker:[address('172.20.0.1')],Ethernet:[{...address('fe80::123'),family:'IPv6'}]}).chosen,'');
});
