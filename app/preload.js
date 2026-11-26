'use strict';
// Pont minimal et sûr entre les pages (overlay / panneau) et le processus principal. Aucune API Node n'est exposée aux pages.
const { contextBridge, ipcRenderer } = require('electron');

function on(channel, cb) {
  const h = (_e, data) => { try { cb(data); } catch (err) { console.error(err); } };
  ipcRenderer.on(channel, h);
  return () => ipcRenderer.removeListener(channel, h);
}

contextBridge.exposeInMainWorld('foni', {
  platform: process.platform,
  getState: () => ipcRenderer.invoke('tt:get-state'),
  saveConfig: (cfg) => ipcRenderer.invoke('tt:save-config', cfg),
  importCode: (code) => ipcRenderer.invoke('tt:import-code', code),
  activate: (cfg) => ipcRenderer.invoke('tt:activate', cfg),
  deactivate: () => ipcRenderer.invoke('tt:deactivate'),
  growNow: () => ipcRenderer.invoke('tt:grow-now'),
  quit: () => ipcRenderer.invoke('tt:quit'),
  getStore: () => ipcRenderer.invoke('tt:get-store'),
  openExternal: (url) => ipcRenderer.invoke('tt:open-external', url),
  setInteractive: (v) => ipcRenderer.send('tt:interactive', !!v),
  onTick: (cb) => on('tt:tick', cb),
  onConfig: (cb) => on('tt:config', cb),
  onGrowNow: (cb) => on('tt:grow-now', cb),
  onState: (cb) => on('tt:state', cb),
  onAction: (cb) => on('tt:action', cb),
  onDeepLink: (cb) => on('tt:deeplink', cb),
  onLook: (cb) => on('tt:look', cb)
});
