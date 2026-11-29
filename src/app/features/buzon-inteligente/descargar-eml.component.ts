// «Correos para pruebas (.eml)»: sube la lista que deja buscar-casos-bateria.ps1
// (asuntos-*.csv: Caso;Asunto;InternetMessageId) y descarga un .zip con la copia
// exacta de esos correos, para la batería del laboratorio. Exige el buzón conectado
// (sirve pausado: el worker no lo procesa).

import { Component, inject, input, signal } from '@angular/core';
import { LucideAngularModule } from 'lucide-angular';
import { ToastService } from '../../core/services/toast.service';
import { Buzon, BuzonApi } from './buzon.api';

/** Máximo por llamada del backend (`/correos-eml`). */
const POR_LLAMADA = 100;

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
          Sube la lista que deja <span class="mono">buscar-casos-bateria.ps1</span> (asuntos-*.csv) y descarga la copia exacta de esos correos en un .zip.
          No mueve, no marca leído ni etiqueta nada. Necesita el buzón conectado; si está pausado, no procesa correos.
        </p>
      </div>
      <div class="row">
        <label class="btn outline sm" [class.disabled]="trabajando()">
          <lucide-icon name="upload" [size]="13" /> {{ trabajando() ? 'Descargando…' : 'Subir lista y descargar' }}
          <input type="file" accept=".csv,text/csv" hidden [disabled]="trabajando()" (change)="subir($event)" />
        </label>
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

  protected async subir(e: Event): Promise<void> {
    const input = e.target as HTMLInputElement;
    const archivo = input.files?.[0];
    input.value = '';
    if (!archivo) return;
    this.trabajando.set(true);
    try {
      const correos = correosDeLista(await archivo.text());
      if (!correos.length) throw new Error('La lista no trae correos.');
      const partes = Math.ceil(correos.length / POR_LLAMADA);
      for (let i = 0; i < partes; i++) {
        this.estado.set(`Descargando ${correos.length} correo(s)${partes > 1 ? ` · parte ${i + 1} de ${partes}` : ''}…`);
        const nombre = `correos-${this.buzon().nombre}${partes > 1 ? `-${i + 1}` : ''}.zip`;
        await this.api.descargarCorreosEml(this.buzon(), correos.slice(i * POR_LLAMADA, (i + 1) * POR_LLAMADA), nombre);
      }
      this.estado.set(`Listo: ${correos.length} correo(s). Si alguno no se pudo bajar, el .zip trae «faltan.txt».`);
    } catch (err) {
      this.estado.set('');
      this.toast.error('No se pudieron descargar los correos', err instanceof Error ? err.message : String(err));
    } finally {
      this.trabajando.set(false);
    }
  }
}
