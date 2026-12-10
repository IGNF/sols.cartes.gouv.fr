/**
 * Map configuration: base layers, initial view and control options.
 * Layer names are checked against the GPF WMTS GetCapabilities at runtime (src/map/createWmtsLayer.ts)
 * and were validated on 2026-11-05 (doc/agents/gpf-sols-data.md).
 */
import type { DefaultsOptions } from 'ol/control/defaults';
import type { Options as FullScreenOptions } from 'ol/control/FullScreen';
import type { Options as OverviewMapOptions } from 'ol/control/OverviewMap';
import type { Options as ScaleLineOptions } from 'ol/control/ScaleLine';
import type { Options as ZoomOptions } from 'ol/control/Zoom';
import type {
  CatalogOptions,
  ControlListOptions,
  CoordinateAdvancedSearchOptions,
  DrawingOptions,
  ElevationPathOptions,
  GetFeatureInfoOptions,
  IsocurveOptions,
  LayerImportOptions,
  LayerSwitcherOptions,
  LegendsOptions,
  MeasureAreaOptions,
  MeasureAzimuthOptions,
  MeasureLengthOptions,
  MousePositionOptions,
  ReverseGeocodeOptions,
  RouteOptions,
  SearchEngineAdvancedOptions,
  TerritoriesOptions,
} from '../map/geopf';
import { EXTERNAL_LINKS, GPF_ENDPOINTS, gpfThumbnailUrl } from './urls';

/** WMTS version requested from the GPF. */
export const WMTS_VERSION = '1.0.0';

export interface BaseLayerDefinition {
  /** Stable id used in the client store. */
  id: string;
  /** WMTS layer identifier on https://data.geopf.fr/wmts. */
  layerName: string;
  /** Thumbnail shown in the « Fonds de cartes » tab (gpfThumbnailUrl); none: no image at all. */
  thumbnail?: string;
}

/**
 * Candidate raster base layers, in display order. Only those published in the GPF WMTS GetCapabilities
 * are offered (src/map/baseLayerCatalogue.ts); their label is the capabilities title.
 * On 2026-11-05: all present except GEOGRAPHICALGRIDSYSTEMS.MAPS (not in the public capabilities).
 * CADASTRALPARCELS.PARCELLAIRE_EXPRESS is published but transparent: an overlay, not a background.
 */
export const BASE_LAYER_CANDIDATES = [
  {
    id: 'plan-ign',
    layerName: 'GEOGRAPHICALGRIDSYSTEMS.PLANIGNV2',
    thumbnail: gpfThumbnailUrl('vignette-plan-ign.jpg'),
  },
  {
    id: 'orthophotos',
    layerName: 'ORTHOIMAGERY.ORTHOPHOTOS',
    thumbnail: gpfThumbnailUrl('vignette-bd-ortho.jpg'),
  },
  {
    id: 'cartes-ign',
    layerName: 'GEOGRAPHICALGRIDSYSTEMS.MAPS',
    thumbnail: gpfThumbnailUrl('vignette-scan-25.jpg'),
  },
  {
    id: 'relief',
    layerName: 'ELEVATION.SLOPES',
    thumbnail: gpfThumbnailUrl('vignette-bd-alti.jpg'),
  },
  {
    id: 'etat-major',
    layerName: 'GEOGRAPHICALGRIDSYSTEMS.ETATMAJOR40',
    thumbnail: gpfThumbnailUrl('vignette-scan-EM-40k.jpg'),
  },
  {
    id: 'photos-1950-1965',
    layerName: 'ORTHOIMAGERY.ORTHOPHOTOS.1950-1965',
    thumbnail: gpfThumbnailUrl('vignette-bd-orthohisto.jpg'),
  },
] as const satisfies readonly BaseLayerDefinition[];

export type BaseLayerId = (typeof BASE_LAYER_CANDIDATES)[number]['id'];

export const DEFAULT_BASE_LAYER_ID: BaseLayerId = 'plan-ign';

/**
 * zIndex given to the base layer before it is added, so the geopf LayerSwitcher sorts the layers by
 * zIndex (list and drawing order) instead of putting the newest layer, possibly the base, on top.
 * It must be the smallest positive integer: the switcher treats 0 as "no zIndex" and iterates its
 * zIndex buckets with for...in, where a negative key comes after the positive ones (on top).
 * Ties keep the map collection order, where the base layer is first.
 */
export const BASE_LAYER_Z_INDEX = 1;

/** Attribution shown for every GPF base layer (the WMTS capabilities carry no attribution). */
export const GPF_ATTRIBUTION = `<a href="${EXTERNAL_LINKS.cartesGouv}" target="_blank" rel="noopener noreferrer">IGN – Géoplateforme</a>`;

/**
 * Delay before the single retry of a tile that failed to load: the GPF intermittently answers 400/404
 * on valid tiles (doc/agents/QUESTIONS.md M-2).
 */
export const TILE_RETRY_DELAY_MS = 500;

/**
 * Wait for a catalogue thumbnail (GPF annexes) before giving up on it: a stalled request otherwise leaves
 * an empty slot (M16 review); the thumbnails load even with the panel closed, within 1 s normally.
 */
export const THUMBNAIL_LOAD_TIMEOUT_MS = 10_000;

/**
 * GPF capabilities requests (src/map/fetchHedged.ts). The GPF intermittently accepts a request and never
 * answers (D-carto-1: about 1 in 5 GetCapabilities in curl on 2026-11-05, 3 in 40 on 2026-11-06), answers
 * late, or stops sending the body (D-carto-11: once in about 200 browser loads). Headers normally arrive
 * within 0.1 to 1 s and the body 0.1 s later: after the hedge delay without any progress (headers or body
 * bytes), another request is sent alongside (the earlier ones keep running), up to GPF_REQUEST_ATTEMPTS;
 * the first complete answer wins. No progress at all during the deadline: failure (alert). A slow network
 * that keeps receiving bytes is never cut off (M15).
 */
export const GPF_REQUEST_HEDGE_DELAY_MS = 1_500;
export const GPF_REQUEST_ATTEMPTS = 5;
export const GPF_REQUEST_DEADLINE_MS = 16_000;
/** Options of `fetchHedged` for every GPF capabilities request. */
export const GPF_CAPABILITIES_FETCH = {
  hedgeDelayMs: GPF_REQUEST_HEDGE_DELAY_MS,
  attempts: GPF_REQUEST_ATTEMPTS,
  deadlineMs: GPF_REQUEST_DEADLINE_MS,
} as const;
/** New rounds after an HTTP error or an unreadable document (never after the deadline), and their delay. */
export const GPF_REQUEST_RETRIES = 1;
export const GPF_REQUEST_RETRY_DELAY_MS = 300;

/** Initial view: metropolitan France, Web Mercator. */
export const INITIAL_VIEW = {
  centerLonLat: [2.5, 46.6],
  zoom: 6,
  minZoom: 2,
  maxZoom: 19,
} as const;

/** Options of the geopf-extensions LayerSwitcher control (names checked in LayerSwitcher.d.ts). */
export const LAYER_SWITCHER_OPTIONS: LayerSwitcherOptions = {
  position: 'top-right',
  collapsed: true,
  panel: true,
  // No counter: its visible number is not part of the button name "Ma sélection de cartes"
  // (axe label-content-name-mismatch, RGAA 6.1/WCAG 2.5.3).
  counter: false,
  allowDelete: false,
  allowEdit: false,
};

/** Accessible name of the map container. */
export const MAP_LABEL = 'Carte interactive des données sols';

/**
 * Description of the map container, read when the keyboard reaches it: the keys of the OpenLayers KeyboardPan
 * and KeyboardZoom interactions (they also act with nothing focused, src/map/interactions.ts, M25).
 */
export const MAP_KEYBOARD_HINT =
  'Utilisez les flèches pour déplacer la carte, les touches + et - pour zoomer.';

/**
 * OpenLayers default controls: zoom and attribution are replaced by their geopf-extensions versions
 * (src/hooks/useMapControls.ts); rotation keeps the OL control with a French label.
 */
export const DEFAULT_CONTROLS_OPTIONS: DefaultsOptions = {
  zoom: false,
  attribution: false,
  rotateOptions: { tipLabel: 'Réinitialiser l’orientation' }, // same text as CONTROL_LABELS.rotate
};

/** Position of a geopf-extensions control (values listed in Controls/Control.js). */
export type ControlPosition = 'top-left' | 'top-right' | 'bottom-left' | 'bottom-right';

/**
 * Options every geopf-extensions control reads (`Controls/Control.js` constructor, `setMap`) but which the
 * `.d.ts` of most controls omit (upstream gap, doc/agents/geopf-ext.md §10): position container, button
 * glued to the previous one (`gutter: false`), entry in the ControlList (« Afficher tous les outils »).
 */
export interface ControlPlacement {
  position?: ControlPosition;
  gutter?: boolean;
  listable?: boolean;
}

/** Titles of the vector layers the tools draw (listed by the LayerSwitcher). */
const TOOL_LAYERS = {
  measureLength: { title: 'Mesure de distance', description: 'Tracé de la mesure de distance' },
  measureArea: { title: 'Mesure de surface', description: 'Tracé de la mesure de surface' },
  measureAzimuth: { title: 'Mesure d’azimut', description: 'Tracé de la mesure d’azimut' },
  elevationPath: { title: 'Profil altimétrique', description: 'Tracé du profil altimétrique' },
  route: { title: 'Itinéraire', description: 'Itinéraire calculé par la Géoplateforme' },
  isocurve: { title: 'Zone selon le temps de trajet', description: 'Isochrone ou isodistance' },
  reverseGeocode: {
    title: 'Adresses trouvées',
    description: 'Résultats de la recherche d’adresse',
  },
  drawing: { title: 'Mes annotations', description: 'Croquis dessiné sur la carte' },
} as const;

/**
 * Road2 resource used for routes and isochrones: lists `car`/`pedestrian` profiles and `fastest`/`shortest`
 * (`/navigation/getcapabilities`, 2026-11-05). geoportal-access-lib 3.4.7 defaults to `bdtopo-osrm`, which
 * the service no longer knows (HTTP 400 "Parameter 'resource' is invalid").
 */
export const NAVIGATION_RESOURCE = 'bdtopo-pgr';

/** Built-in territories of the Territories control left out, as in cartes.gouv.fr (TAAF, Paris petite couronne). */
/**
 * Tools whose button is on the map from the start (v1.1, as on cartes.gouv.fr); the other listable tools
 * get their button once chosen in « Afficher tous les outils » (src/hooks/useMapTools.ts).
 */
export const DEFAULT_TOOLS: readonly string[] = [
  'MeasureLength',
  'MeasureArea',
  'Drawing',
  'Route',
];

export const EXCLUDED_TERRITORY_IDS: readonly string[] = ['ATF', 'IDF'];

/**
 * Coordinate systems of the MousePosition control (entrée carto, `Controls.vue`): the two OpenLayers
 * built-ins and Lambert 93, whose definition the geopf CRS module registers before the tools are created
 * (the control resolves every system with `ol/proj.get` when it initialises).
 */
export const MOUSE_POSITION_SYSTEMS = [
  { label: 'Géographiques', crs: 'EPSG:4326', type: 'Geographical' },
  { label: 'Web Mercator', crs: 'EPSG:3857', type: 'Metric' },
  { label: 'Lambert 93', crs: 'EPSG:2154', type: 'Metric' },
] as const;

/**
 * Projections registered through the geopf CRS module before the tools are created: MousePosition
 * always resolves Lambert 93 and Lambert II étendu for its default list (`_initProjectionSystems`,
 * even with explicit `systems`; upstream gap) and throws when one is unknown to OpenLayers.
 */
export const TOOL_PROJECTIONS: readonly string[] = ['EPSG:2154', 'EPSG:27572'];

/**
 * Options of the map tools; geopf-ext Zoom/FullScreen take OL options plus `position`.
 * Names and values checked in the `.d.ts` of 1.0.0-beta.16 and in IGNF/cartes.gouv.fr-entree-carto
 * (`src/components/carte/Controls.vue`); the GPF service URLs come from GPF_ENDPOINTS.
 * `altitude` (MousePosition), `noDataMessage` (GetFeatureInfo) and `export` payloads are documented in the
 * JSDoc of the controls but missing from their `.d.ts` (upstream gap).
 */
export const MAP_TOOLS_OPTIONS = {
  // M16: bottom right below the full screen button, next to the scale line (as on cartes.gouv.fr).
  zoom: { position: 'bottom-right' } satisfies ZoomOptions & { position: ControlPosition },
  // v1.1: bottom right, next to the scale line (as on cartes.gouv.fr).
  fullScreen: {
    position: 'bottom-right',
    tipLabel: 'Plein écran',
  } satisfies FullScreenOptions & { position: ControlPosition },
  scaleLine: { units: 'metric', minWidth: 80 } satisfies ScaleLineOptions,
  /**
   * M19, as on cartes.gouv.fr and guichet-collaboratif: `SearchEngineAdvanced` (SearchEngineAdvanced.d.ts),
   * geolocation (« Me géolocaliser ») first in the « Avancée » panel, and in the suggestions header when the
   * input has the focus. Geocoding through geoportal-access-lib's GPF defaults (no `serverUrl`: geopf would
   * `eval` it, §5.7); `ariaLabel` names the input (it has no `<label>`).
   */
  search: {
    placeholder: 'Rechercher un lieu, une adresse',
    ariaLabel: 'Rechercher un lieu ou une adresse', // same text as CONTROL_LABELS.searchInput
  } satisfies SearchEngineAdvancedOptions,
  /**
   * Advanced forms of the search engine: only « Coordonnées » (as guichet-collaboratif), the one calling no
   * service. cartes.gouv.fr also has « Code INSEE », « Lieux et toponymes » and « Parcelles cadastrales »,
   * which call geo.api.gouv.fr and apicarto.ign.fr, hardcoded upstream (not the GPF): QUESTIONS M-7.
   * Systems: those of the cursor coordinates tool; the form registers them through the geopf CRS module.
   */
  coordinateSearch: {
    name: 'Coordonnées',
    coordinateSearch: { systems: [...MOUSE_POSITION_SYSTEMS] },
  } satisfies CoordinateAdvancedSearchOptions,
  layerImport: {
    position: 'top-left',
    gutter: false,
    title: 'Importer des données',
  } satisfies LayerImportOptions & ControlPlacement,
  getFeatureInfo: {
    position: 'top-left',
    gutter: false,
    button: true,
    active: false,
    noDataMessage:
      '<p class="fr-text--sm fr-mb-0">Aucune information disponible ici : aucune couche interrogeable à cet endroit.</p>',
  } satisfies GetFeatureInfoOptions & ControlPlacement & { noDataMessage: string },
  controlList: {
    position: 'top-right',
    gutter: false,
    collapsed: true,
    header: true,
    // Required: the control only creates its state map when sortable (else opening the list throws).
    sortable: true,
  } satisfies ControlListOptions & ControlPlacement,
  measureLength: {
    position: 'top-right',
    gutter: false,
    listable: true,
    layerDescription: TOOL_LAYERS.measureLength,
  } satisfies MeasureLengthOptions & ControlPlacement,
  measureArea: {
    position: 'top-right',
    gutter: false,
    listable: true,
    layerDescription: TOOL_LAYERS.measureArea,
  } satisfies MeasureAreaOptions & ControlPlacement,
  measureAzimuth: {
    position: 'top-right',
    gutter: false,
    listable: true,
    geodesic: true,
    layerDescription: TOOL_LAYERS.measureAzimuth,
  } satisfies MeasureAzimuthOptions & ControlPlacement,
  mousePosition: {
    position: 'top-right',
    gutter: false,
    listable: true,
    collapsed: true,
    editCoordinates: true,
    displayAltitude: true,
    systems: [...MOUSE_POSITION_SYSTEMS],
    altitude: { serviceOptions: { serverUrl: GPF_ENDPOINTS.elevation } },
  } satisfies MousePositionOptions &
    ControlPlacement & { altitude: { serviceOptions: { serverUrl: string } } },
  elevationPath: {
    position: 'top-right',
    gutter: false,
    listable: true,
    elevationPathOptions: { serverUrl: GPF_ENDPOINTS.elevationLine },
    layerDescription: TOOL_LAYERS.elevationPath,
    // Boolean only: the default is `false` and geopf merges options into it (an object would throw).
    export: true,
  } satisfies ElevationPathOptions & ControlPlacement,
  route: {
    position: 'top-right',
    gutter: false,
    listable: true,
    prettifyCompute: true,
    routeOptions: { serverUrl: GPF_ENDPOINTS.route, resource: NAVIGATION_RESOURCE },
    autocompleteOptions: { serverUrl: GPF_ENDPOINTS.geocodeCompletion },
    layerDescription: TOOL_LAYERS.route,
    // Boolean only: the default is `false` and geopf merges options into it (an object would throw).
    export: true,
  } satisfies RouteOptions & ControlPlacement,
  isocurve: {
    position: 'top-right',
    gutter: false,
    listable: true,
    isocurveOptions: { serverUrl: GPF_ENDPOINTS.isochrone, resource: NAVIGATION_RESOURCE },
    autocompleteOptions: { serverUrl: GPF_ENDPOINTS.geocodeCompletion },
    layerDescription: TOOL_LAYERS.isocurve,
    // Boolean only: the default is `false` and geopf merges options into it (an object would throw).
    export: true,
  } satisfies IsocurveOptions & ControlPlacement,
  reverseGeocode: {
    position: 'top-right',
    gutter: false,
    listable: true,
    reverseGeocodeOptions: { serverUrl: GPF_ENDPOINTS.geocodeReverse },
    layerDescription: TOOL_LAYERS.reverseGeocode,
  } satisfies ReverseGeocodeOptions & ControlPlacement,
  drawing: {
    position: 'top-right',
    gutter: false,
    listable: true,
    layerDescription: TOOL_LAYERS.drawing,
    tools: { export: true },
  } satisfies DrawingOptions & ControlPlacement,
  legends: {
    position: 'bottom-left',
    gutter: false,
    panel: true,
    auto: true,
    draggable: false,
    collapsed: true,
  } satisfies LegendsOptions & ControlPlacement,
  territories: {
    position: 'bottom-left',
    gutter: false,
    panel: true,
    auto: false, // our own list: the built-in one minus EXCLUDED_TERRITORY_IDS
    thumbnail: false,
    reduce: false,
    tiles: 3,
    title: 'Sélectionner un territoire',
    collapsed: true,
  } satisfies TerritoriesOptions & ControlPlacement,
  overviewMap: {
    position: 'bottom-left',
    gutter: false,
    collapsed: true,
  } satisfies OverviewMapOptions & ControlPlacement,
};

/**
 * Catalogue of the GIS Sol datasets (geopf Catalog control, M9): names checked in Catalog.d.ts. The
 * `Categories` type declares `field`, `value` and `clusterOptions` as required although a category with
 * `filter: null` needs none of them (upstream typing gap): the list is cast.
 */
/** Field of the catalogue entries that tells the category they belong to (src/map/catalogConfig.ts). */
export const CATALOG_KIND_FIELD = 'kind';
export const CATALOG_KINDS = { sols: 'sols', baseLayer: 'fond' } as const;
export type CatalogKind = (typeof CATALOG_KINDS)[keyof typeof CATALOG_KINDS];

/** Ids of the catalogue categories (tab ids `tabbutton-<n>_<id>`, checkbox names `checkboxes-<id>`). */
export const CATALOG_CATEGORY_IDS = { sols: 'sols', baseLayers: 'fonds' } as const;

export const CATALOG_CATEGORIES = [
  {
    title: 'Données sols',
    id: CATALOG_CATEGORY_IDS.sols,
    producer: true,
    order: true,
    filter: { field: CATALOG_KIND_FIELD, value: CATALOG_KINDS.sols },
  },
  {
    title: 'Fonds de cartes',
    id: CATALOG_CATEGORY_IDS.baseLayers,
    producer: false,
    order: false,
    filter: { field: CATALOG_KIND_FIELD, value: CATALOG_KINDS.baseLayer },
  },
] as unknown as NonNullable<CatalogOptions['categories']>;

export const CATALOG_OPTIONS = {
  position: 'top-right',
  gutter: true,
  collapsed: true,
  titlePrimary: 'Catalogue de cartes',
  layerLabel: 'title',
  layerThumbnail: true,
  size: 'lg',
  tabHeightAuto: false,
  addToMap: false, // the store adds the layers (legend, retry, availability as for every sols layer)
  auto: false, // tick state kept by the app per dataset (src/map/catalogConfig.ts, syncCatalogTicks)
  optimisation: 'none',
  search: {
    display: true,
    label: 'Rechercher une donnée',
    // Raw title, abstract and producer (`search` in catalogConfig.ts), then the layer name.
    criteria: ['search', 'name'],
  },
  categories: CATALOG_CATEGORIES,
} satisfies CatalogOptions & ControlPlacement;

/** Query parameters of the cartes.gouv.fr permalink (src/map/permalink.ts, src/map/deepLink.ts). */
export const PERMALINK_PARAMS = {
  center: 'c',
  zoom: 'z',
  layers: 'l',
} as const;

/** Notices of the map page about its layers and the catalogue. */
export const MAP_NOTICES = {
  unavailableTitle: 'Couche indisponible',
  unavailable: (title: string) =>
    `La Géoplateforme ne renvoie pas d’image pour la couche « ${title} » pour le moment : retirez-la depuis le catalogue de la carte ou réessayez plus tard.`,
  catalogueUnavailableTitle: 'Catalogue indisponible',
  catalogueUnavailable:
    'Le catalogue des données sols n’a pas pu être chargé sur la carte. Toutes les données restent consultables ici :',
  /** Notices of the « Fonds de cartes » tab of the catalogue while its entries are not there (M15). */
  baseLayersLoading: 'Chargement des fonds de cartes de la Géoplateforme…',
  baseLayersError:
    'Les fonds de cartes n’ont pas pu être chargés depuis la Géoplateforme. Rechargez la page pour réessayer.',
  baseLayersReload: 'Recharger la page',
  baseLayersEmpty: 'Aucun fond de carte prévu n’est publié par la Géoplateforme.',
} as const;

/**
 * Wait for every tile of the view before the print export gives up: the GPF can accept a tile request
 * and never answer (D-carto-1), and OpenLayers then never reports the map as rendered.
 */
export const PRINT_RENDER_TIMEOUT_MS = 20_000;

/**
 * Options of the print dialog, as in guichet-collaboratif's ExportMapModal (`exportMapUtils.ts`): paper
 * sizes (portrait width × height, in mm, in guichet's order), margins (mm), output formats.
 */
export const PRINT_PAPER_SIZES_MM = {
  A4: [210, 297],
  A3: [297, 420],
  A2: [420, 594],
  A1: [594, 841],
  A0: [841, 1189],
  A5: [148, 210],
  B4: [250, 353],
  B5: [176, 250],
} as const satisfies Record<string, readonly [number, number]>;
export type PrintPaperSize = keyof typeof PRINT_PAPER_SIZES_MM;
export type PrintOrientation = 'portrait' | 'landscape';
export const PRINT_MARGINS_MM = [0, 5, 10] as const;
export type PrintMargin = (typeof PRINT_MARGINS_MM)[number];
export const PRINT_FORMATS = ['PNG', 'JPEG', 'PDF'] as const;
export type PrintFormat = (typeof PRINT_FORMATS)[number];
/**
 * State of the print preview (usePrintPreview): `loading` (layers not drawn yet, or the main map has none
 * yet), `ready` (drawn with at least one visible layer: it can be exported), `empty` (the main map shows no
 * layer: nothing to print), `timeout` (still not drawn after PRINT_RENDER_TIMEOUT_MS: a GPF tile or the
 * capabilities never answered).
 */
export type PrintPreviewPhase = 'loading' | 'ready' | 'empty' | 'timeout';

/** Initial choices of the print dialog (guichet's defaults). */
export const PRINT_DEFAULTS = {
  orientation: 'portrait',
  paper: 'A4',
  marginMm: 5,
  format: 'PNG',
} as const satisfies {
  orientation: PrintOrientation;
  paper: PrintPaperSize;
  marginMm: PrintMargin;
  format: PrintFormat;
};

/** Output resolution of the printed page (guichet: 120 dpi, times the screen's pixel ratio). */
export const PRINT_RESOLUTION_DPI = 120;
/** Delay before the object URL of an exported file is revoked (an immediate revoke can cancel the download). */
export const PRINT_DOWNLOAD_REVOKE_DELAY_MS = 10_000;
/** JPEG quality of the JPEG export and of the image embedded in the PDF (guichet: 0.98). */
export const PRINT_JPEG_QUALITY = 0.98;

/** Strings of the « Imprimer une carte » dialog (guichet-collaboratif `ExportMapModal.locale.tsx`). */
export const PRINT_LABELS = {
  button: 'Imprimer',
  title: 'Imprimer une carte',
  validate: 'Imprimer la carte',
  layout: 'Mise en page',
  orientation: {
    portrait: 'Portrait',
    landscape: 'Paysage',
  } satisfies Record<PrintOrientation, string>,
  dimensions: 'Dimensions',
  paperOption: (size: PrintPaperSize, widthMm: number, heightMm: number) =>
    `${size} – ${widthMm} × ${heightMm} mm`,
  margin: 'Marge',
  marginOption: {
    0: 'Aucune – 0 mm',
    5: 'Petite – 5 mm',
    10: 'Grande – 10 mm',
  } satisfies Record<PrintMargin, string>,
  titleLabel: 'Titre de la carte',
  defaultTitle: 'Carte des sols',
  /** Legend of the two check boxes (guichet has none: a DSFR fieldset needs one, RGAA 11.6). */
  elements: 'Éléments de la page',
  hideTitle: 'Désactiver le titre',
  hideScale: 'Désactiver l’échelle',
  exportFormat: 'Format d’export',
  preview: 'Aperçu de la carte à imprimer',
  previewHint:
    'Déplacez ou zoomez l’aperçu (souris, flèches, touches + et -) pour cadrer la carte imprimée.',
  busy: 'Préparation de la carte…',
  /** Why the preview cannot be exported yet (usePrintPreview phases; export disabled meanwhile). */
  previewPhase: {
    loading: 'Chargement de l’aperçu de la carte…',
    empty: 'Aucune couche n’est affichée sur la carte : affichez-en une pour l’imprimer.',
    timeout:
      'L’aperçu ne s’est pas chargé à temps : la Géoplateforme ne répond pas pour une partie de la carte. Fermez la fenêtre et réessayez plus tard.',
  } satisfies Record<Exclude<PrintPreviewPhase, 'ready'>, string>,
  success: 'Export réussi',
  error: 'Erreur lors de l’export',
  exportFailed:
    'l’image de la carte n’a pas pu être produite. Une donnée importée depuis un autre serveur peut l’empêcher : retirez-la puis réessayez.',
} as const;

/**
 * Accessible names of map controls whose visible content is a glyph (OL rotate "⇧") or
 * which have no label (geopf search input), or whose geopf label is unclear ("Afficher plus" on the
 * ControlList button). Set as aria-label before the control is added (RGAA 11.1). Also the visible texts
 * the geopf controls hardcode and that the app replaces.
 */
export const CONTROL_LABELS = {
  rotate: 'Réinitialiser l’orientation',
  searchInput: 'Rechercher un lieu ou une adresse',
  controlList: 'Afficher tous les outils',
  /**
   * Visible title of the ControlList panel, hardcoded « Mes outils » upstream (`ControlList._initContainer`,
   * no option): replaced by src/map/labelControls.ts `labelPanelTitle`; also the panel's accessible name.
   */
  controlListTitle: 'Tous les outils',
  catalog: 'Catalogue de cartes',
  /**
   * « Avancée » button of the search engine (M19): geopf names it « Afficher les options avancées », which does not
   * contain its visible text (axe label-content-name-mismatch, RGAA 6.1/WCAG 2.5.3); same text as its geopf `title`.
   */
  advancedSearch: 'Recherche avancée',
} as const;

/**
 * Accessible names of the geopf-extensions dialogs, keyed by their id prefix.
 * geopf-extensions 1.0.0-beta.16 renders them as DSFR `fr-modal` dialogs without a name.
 */
export const GEOPF_DIALOG_LABELS: Readonly<Record<string, string>> = {
  GPlayersList: 'Gestionnaire de couches',
  GPlayerInfoPanel: 'Informations sur la couche',
  GPlayerStylePanel: 'Style de la couche',
  GPautoCompleteList: 'Suggestions de lieux',
  GPgeocodeResultsList: 'Résultats de la recherche de lieu',
  // Tools (M8)
  GPlegendsPanel: 'Légendes',
  GPterritoriesPanel: 'Sélectionner un territoire',
  GPcontrolListPanel: CONTROL_LABELS.controlListTitle,
  GPmousePositionPanel: 'Coordonnées du curseur',
  GPelevationPathPanel: 'Profil altimétrique',
  GProutePanel: 'Itinéraire',
  GProuteResultsPanel: 'Résultats de l’itinéraire',
  GPisochronPanel: 'Zone selon le temps de trajet ou la distance',
  GPisoResultsPanel: 'Résultats de l’isochrone',
  GPreverseGeocodingPanel: 'Trouver une adresse',
  GPreverseGeocodingResultsPanel: 'Adresses trouvées',
  GPreverseGeocodingResultsList: 'Adresses trouvées',
  GPdrawingPanel: 'Annoter la carte',
  GPimportPanel: 'Importer des données',
  GPimportGetCapPanel: 'Couches du service',
  GPimportMapBoxPanel: 'Style de la couche importée',
  GPgetFeatureInfoPanel: 'Informations sur les couches',
  GPlocationAutoCompleteList: 'Suggestions de lieux',
  GPcatalogPanel: 'Catalogue de cartes',
  // Sub-dialog of the Territories panel (fixed id, no uid).
  'gpf-territories-views-container-id': 'Vues des territoires',
};

/** Names of the icon-only buttons of the Legends and Territories panels (src/map/labelToolButtons.ts). */
export const TOOL_BUTTON_LABELS = {
  showLegend: 'Afficher la légende',
  removeTerritory: 'Retirer le territoire',
  /** Checkbox of a catalogue entry (its visible label is not associated with the input). */
  addToMap: 'Ajouter à la carte',
  /** Checkbox of a « Fonds de cartes » entry (one base layer at a time). */
  showBaseLayer: 'Afficher le fond de carte',
  /** Name of the catalogue's category tab list (rendered with `aria-label="presentation"`). */
  catalogCategories: 'Catégories du catalogue',
} as const;

/**
 * Display preference for "Ajouter à la carte": WMTS first (EPSG:2154 layers are reprojected after
 * loading the geopf CRS module), then WMS raster, then WMS vector. TMS (MapLibre styles) and WFS are not drawn in v0.
 */
export const DISPLAYABLE_SOLS_SERVICES = ['wmts', 'wms-raster', 'wms-vector'] as const;

/** Attribution of the sols layers. */
export const SOLS_ATTRIBUTION = `<a href="${EXTERNAL_LINKS.gisSol}" target="_blank" rel="noopener noreferrer">GIS Sol – INRAE</a>`;

/** An overlay is reported unavailable after this many tile errors without any loaded tile. */
export const OVERLAY_UNAVAILABLE_AFTER_ERRORS = 3;

/** Length of the abstract excerpt shown in the list view (src/text/excerpt.ts). */
export const ABSTRACT_EXCERPT_LENGTH = 180;
