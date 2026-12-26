"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { HgIcon } from "@/components/hg-icon";
import { CoordinateDigits } from "@/components/ontology-form/coordinate-digits";
import { cn } from "@/lib/utils";
import { OPENSTREETMAP_TILE_LAYER } from "@/lib/map-tiles";
import { MAP_DEFAULT } from "@/lib/map-config";

type LatLng = { lat?: string; lng?: string };

interface GeoPointFieldProps {
  idPrefix: string;
  value: LatLng | null | undefined;
  onChange: (next: LatLng) => void;
  disabled?: boolean;
  errorRing?: string;
  /** When map tiles fail (offline), show manual inputs only */
  preferInputsOnly?: boolean;
}

/**
 * Leaflet map picker + lat/lng inputs + optional GPS.
 * Leaflet is loaded dynamically so SSR bundles stay small.
 */
export function GeoPointField({
  idPrefix,
  value,
  onChange,
  disabled,
  errorRing,
  preferInputsOnly = false,
}: GeoPointFieldProps) {
  const t = useTranslations("contribute.coordinates");
  const markerTitle = t("markerTitle");
  const mapHostRef = useRef<HTMLDivElement>(null);
  const mapInstanceRef = useRef<import("leaflet").Map | null>(null);
  const markerRef = useRef<import("leaflet").Marker | null>(null);
  const markerIconRef = useRef<import("leaflet").DivIcon | null>(null);
  const [mapReady, setMapReady] = useState(false);
  const [mapError, setMapError] = useState<string | null>(null);

  // Latest onChange, so the map is not torn down and rebuilt each time the
  // parent re-renders with a new callback (every keystroke in a digit box).
  const onChangeRef = useRef(onChange);
  useEffect(() => {
    onChangeRef.current = onChange;
  }, [onChange]);

  const lat = value?.lat ?? "";
  const lng = value?.lng ?? "";

  const syncMarker = useCallback(
    (L: typeof import("leaflet"), latNum: number, lngNum: number) => {
      const map = mapInstanceRef.current;
      // Guard: setView during/after teardown throws `_leaflet_pos` of undefined.
      if (!map || !(map as unknown as { _loaded?: boolean })._loaded) return;
      if (!markerRef.current) {
        markerRef.current = L.marker([latNum, lngNum], {
          ...(markerIconRef.current ? { icon: markerIconRef.current } : {}),
          title: markerTitle,
          alt: markerTitle,
          keyboard: false,
        }).addTo(map);
      } else {
        markerRef.current.setLatLng([latNum, lngNum]);
      }
      // No pan animation: values change per typed digit, and an animation
      // still running when the question changes throws `_leaflet_pos`.
      map.setView([latNum, lngNum], map.getZoom() > 14 ? map.getZoom() : 15, {
        animate: false,
      });
    },
    [markerTitle]
  );

  useEffect(() => {
    if (preferInputsOnly || disabled) return;
    let cancelled = false;
    (async () => {
      try {
        const L = await import("leaflet");
        await import("leaflet/dist/leaflet.css");
        // Draw the pin from the HeritageGraph icon set instead of Leaflet's
        // default PNG, which loads from a CDN and shows as a broken image
        // when that request is blocked or offline.
        const { renderToStaticMarkup } = await import("react-dom/server");
        markerIconRef.current = L.divIcon({
          className: "",
          html: renderToStaticMarkup(
            <span className="flex flex-col items-center">
              <span className="flex h-8 w-8 items-center justify-center border-2 border-primary-foreground bg-primary text-primary-foreground">
                <HgIcon name="place" size={18} />
              </span>
              <span className="h-2.5 w-0.5 bg-primary" />
            </span>
          ),
          iconSize: [32, 42],
          iconAnchor: [16, 42],
        });
        if (cancelled || !mapHostRef.current) return;
        const el = mapHostRef.current;
        const initLat = parseFloat(String(value?.lat ?? "").replace(",", "."));
        const initLng = parseFloat(String(value?.lng ?? "").replace(",", "."));
        const hasValue = Number.isFinite(initLat) && Number.isFinite(initLng);
        // When the field has no value, open at the deployment's configured default
        // (a neutral world view unless re-homed via NEXT_PUBLIC_MAP_DEFAULT_*).
        const center: [number, number] = hasValue
          ? [initLat, initLng]
          : [MAP_DEFAULT.lat, MAP_DEFAULT.lon];
        const map = L.map(el, {
          zoomControl: true,
          attributionControl: true,
        }).setView(center, hasValue ? 12 : MAP_DEFAULT.zoom);
        L.tileLayer(OPENSTREETMAP_TILE_LAYER.url, {
          maxZoom: OPENSTREETMAP_TILE_LAYER.maxZoom,
          attribution: OPENSTREETMAP_TILE_LAYER.attribution,
        }).addTo(map);
        map.on("click", (e) => {
          const { lat: la, lng: ln } = e.latlng;
          onChangeRef.current({ lat: la.toFixed(6), lng: ln.toFixed(6) });
          syncMarker(L, la, ln);
        });
        mapInstanceRef.current = map;
        if (Number.isFinite(initLat) && Number.isFinite(initLng)) {
          syncMarker(L, initLat, initLng);
        }
        setTimeout(() => {
          if (!cancelled && mapInstanceRef.current === map) {
            try {
              map.invalidateSize();
            } catch {
              /* map already removed */
            }
          }
        }, 50);
        setMapReady(true);
      } catch {
        if (!cancelled) setMapError("Map unavailable; use coordinates below.");
      }
    })();
    return () => {
      cancelled = true;
      const map = mapInstanceRef.current;
      mapInstanceRef.current = null;
      markerRef.current = null;
      try {
        map?.stop();
        map?.remove();
      } catch {
        /* zoom transition can throw `_leaflet_pos` after unmount */
      }
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps -- map init once; marker syncs in a separate effect
  }, [disabled, preferInputsOnly, syncMarker]);

  useEffect(() => {
    if (!mapReady || mapError) return;
    if (!mapInstanceRef.current) return;
    const latNum = parseFloat(String(lat).replace(",", "."));
    const lngNum = parseFloat(String(lng).replace(",", "."));
    if (Number.isFinite(latNum) && Number.isFinite(lngNum)) {
      void import("leaflet").then((Mod) => syncMarker(Mod, latNum, lngNum));
    }
  }, [lat, lng, mapReady, mapError, syncMarker]);

  const useGps = () => {
    if (!navigator.geolocation) {
      setMapError("Geolocation not supported in this browser.");
      return;
    }
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        const la = pos.coords.latitude.toFixed(6);
        const ln = pos.coords.longitude.toFixed(6);
        onChange({ lat: la, lng: ln });
        setMapError(null);
      },
      () => setMapError("Could not read GPS position (permission denied or unavailable).")
    );
  };

  return (
    <div className="space-y-2">
      {!preferInputsOnly && !disabled ? (
        <div className="space-y-1">
          <div
            ref={mapHostRef}
            className={cn(
              "h-48 w-full overflow-hidden border bg-muted/40",
              mapError && "hidden"
            )}
            aria-label="Map: click to set coordinates"
          />
          {mapError ? (
            <p className="text-xs text-warning">{mapError}</p>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button type="button" variant="secondary" size="sm" onClick={useGps} disabled={disabled}>
              Use my GPS
            </Button>
          </div>
        </div>
      ) : null}

      <div className="flex flex-wrap gap-x-6 gap-y-3">
        <CoordinateDigits
          idPrefix={idPrefix}
          axis="lat"
          value={lat}
          onChange={(next) => onChange({ ...value, lat: next, lng })}
          onPastePair={(la, ln) => onChange({ lat: la, lng: ln })}
          disabled={disabled}
          hasError={Boolean(errorRing)}
        />
        <CoordinateDigits
          idPrefix={idPrefix}
          axis="lng"
          value={lng}
          onChange={(next) => onChange({ ...value, lat, lng: next })}
          onPastePair={(la, ln) => onChange({ lat: la, lng: ln })}
          disabled={disabled}
          hasError={Boolean(errorRing)}
        />
      </div>
      <p className="text-xs text-muted-foreground">{t("pasteHint")}</p>
    </div>
  );
}
