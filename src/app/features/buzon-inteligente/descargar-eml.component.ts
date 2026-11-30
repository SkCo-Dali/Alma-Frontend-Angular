// «Correos para pruebas (.eml)»: sube la lista que deja buscar-casos-bateria.ps1
// (asuntos-*.csv: Caso;Asunto;InternetMessageId) y guarda la copia exacta de esos
// correos (caso-NN.eml) en la carpeta que elija la persona, para la batería del
// laboratorio. Llegan en JSON y se escriben aquí: Zscaler bloquea la descarga de un
// .zip. Exige el buzón conectado (sirve pausado: el worker no lo procesa).

import { Component, inject, input, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { Buzon, BuzonApi, CorreosEml } from './buzon.api';

/** Máximo por llamada del backend (`/correos-eml`). */
const POR_LLAMADA = 100;

/** Carpeta elegida con la API de archivos de Edge/Chrome (no está en los tipos de TS). */
interface Carpeta {
  getFileHandle(nombre: string, o: { create: boolean }): Promise<{ createWritable(): Promise<{ write(d: Blob): Promise<void>; close(): Promise<void> }> }>;
}

function bytes(b64: string): Uint8Array<ArrayBuffer> {
  const bin = atob(b64);
  const u = new Uint8Array(new ArrayBuffer(bin.length));
  for (let i = 0; i < bin.length; i++) u[i] = bin.charCodeAt(i);
  return u;
}

/** Filas de un CSV con comillas («"a;b"», «""»), como el de Export-Csv. */
export function leerCsv(texto: string, sep = ';'): string[][] {
  const filas: string[][] = [];
  let fila: string[] = [];
  let campo = '';
  let comillas = false;
  const t = texto.replace(/^﻿/, '');
  for (let i = 0; i < t.length; i++) {
    const ch = t[i];
    if (comillas) {
      if (ch === '"' && t[i + 1] === '"') { campo += '"'; i++; }
      else if (ch === '"') comillas = false;
      else campo += ch;
    } else if (ch === '"') comillas = true;
    else if (ch === sep) { fila.push(campo); campo = ''; }
    else if (ch === '\n' || ch === '\r') {
      if (ch === '\r' && t[i + 1] === '\n') i++;
      fila.push(campo); campo = '';
      if (fila.some((c) => c.trim())) filas.push(fila);
      fila = [];
    } else campo += ch;
  }
  fila.push(campo);
  if (fila.some((c) => c.trim())) filas.push(fila);
  return filas;
}

/** [{nombre, internet_message_id}] desde el asuntos-*.csv (columnas Caso e InternetMessageId). */
export function correosDeLista(texto: string): { nombre: string; internet_message_id: string }[] {
  const [cab, ...filas] = leerCsv(texto);
  const iCaso = cab?.findIndex((c) => c.trim().toLowerCase() === 'caso') ?? -1;
  const iId = cab?.findIndex((c) => c.trim().toLowerCase() === 'internetmessageid') ?? -1;
  if (iCaso < 0 || iId < 0) throw new Error('La lista debe tener las columnas «Caso» e «InternetMessageId» (la que deja buscar-casos-bateria.ps1).');
  return filas
    .map((f) => ({ nombre: (f[iCaso] ?? '').trim(), internet_message_id: (f[iId] ?? '').trim() }))
    .filter((c) => /^[A-Za-z0-9_-]{1,40}$/.test(c.nombre) && c.internet_message_id.length >= 3);
}

@Component({
  selector: 'alma-descargar-eml',
  imports: [LucideAngularModule],
  styleUrls: ['./buzon-proto.css'],
  template: `
    <div class="glass r-2xl stack" style="padding:16px">
      <div>
        <h2 class="sm b">Correos para pruebas (.eml)</h2>
        <p class="xs muted">
          Sube la lista que deja <span class="mono">buscar-casos-bateria.ps1</span> (asuntos-*.csv), elige la carpeta (por ejemplo la carpeta «bateria» de casos-prueba) y ahí quedan como caso-NN.eml, copia exacta.
          No mueve, no marca leído ni etiqueta nada. Necesita el buzón conectado; si está pausado, no procesa correos.
        </p>
      </div>
      <div class="row">
        <label class="btn outline sm" [class.disabled]="trabajando()">
          <lucide-icon name="upload" [size]="13" /> 1. Subir lista
          <input type="file" accept=".csv,text/csv" hidden [disabled]="trabajando()" (change)="subir($event)" />
        </label>
        <!-- El selector de carpeta solo abre como respuesta directa a un clic: por eso es otro botón. -->
        <button type="button" class="btn sm" [disabled]="!correos().length || trabajando()" (click)="guardarEnCarpeta()">
          <lucide-icon name="download" [size]="13" /> {{ trabajando() ? 'Descargando…' : '2. Elegir carpeta y guardar' }}
        </button>
        @if (estado(); as e) {
          <span class="xs muted">{{ e }}</span>
        }
      </div>
    </div>
  `,
})
export class DescargarEmlComponent {
  private readonly api = inject(BuzonApi);
  private readonly toast = inject(ToastService);

  readonly buzon = input.required<Buzon>();
  protected readonly trabajando = signal(false);
  protected readonly estado = signal('');
  /** Correos de la lista subida (paso 1), a la espera de la carpeta (paso 2). */
  protected readonly correos = signal<{ nombre: string; internet_message_id: string }[]>([]);

  protected async subir(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    try {
      const correos = correosDeLista(await archivo.text());
      if (!correos.length) throw new Error('La lista no trae correos.');
      this.correos.set(correos);
      this.estado.set(`${correos.length} correo(s) en la lista. Ahora elige la carpeta.`);
    } catch (err) {
      this.correos.set([]);
      this.estado.set('');
      this.toast.error('No se pudo leer la lista', err instanceof Error ? err.message : String(err));
    }
  }

  protected async guardarEnCarpeta(): Promise<void> {
    const correos = this.correos();
    if (!correos.length) return;
    try {
      // Lo primero del clic: si antes hay otro await, el navegador ya no lo cuenta como gesto.
      // Sin esa API (otro navegador), se descargan uno a uno.
      const elegir = (window as unknown as { showDirectoryPicker?: (o: object) => Promise<Carpeta> }).showDirectoryPicker;
      const carpeta = elegir ? await elegir.call(window, { mode: 'readwrite' }) : null;
      this.trabajando.set(true);
      let guardados = 0;
      const faltan: string[] = [];
      for (let i = 0; i < correos.length; i += POR_LLAMADA) {
        this.estado.set(`Descargando ${Math.min(i + POR_LLAMADA, correos.length)} de ${correos.length} correo(s)…`);
        const r = await this.api.correosEml(this.buzon().id, correos.slice(i, i + POR_LLAMADA));
        faltan.push(...r.faltan);
        guardados += await this.guardar(r, carpeta);
      }
      if (faltan.length) await this.escribir(carpeta, 'faltan.txt', new Blob([faltan.join('\n') + '\n'], { type: 'text/plain' }));
      this.estado.set(`Listo: ${guardados} correo(s) guardado(s)${faltan.length ? `; ${faltan.length} no se pudieron bajar (ver faltan.txt)` : ''}.`);
    } catch (err) {
      if ((err as { name?: string })?.name === 'AbortError') return; // cerró el selector de carpeta
      this.estado.set('');
      this.toast.error('No se pudieron descargar los correos', err instanceof Error ? err.message : String(err));
    } finally {
      this.trabajando.set(false);
    }
  }

  private async guardar(r: CorreosEml, carpeta: Carpeta | null): Promise<number> {
    for (const a of r.archivos) await this.escribir(carpeta, a.nombre, new Blob([bytes(a.contenido)], { type: 'message/rfc822' }));
    return r.archivos.length;
  }

  /** En la carpeta elegida; sin esa API, como descarga normal del navegador. */
  private async escribir(carpeta: Carpeta | null, nombre: string, blob: Blob): Promise<void> {
    if (carpeta) {
      const w = await (await carpeta.getFileHandle(nombre, { create: true })).createWritable();
      await w.write(blob);
      await w.close();
      return;
    }
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = nombre;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(url), 1000);
  }
}
