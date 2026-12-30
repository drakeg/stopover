export type LatLng = {
    lat: number;
    lng: number;
};
export type Located = LatLng & {
    label: string;
};
export declare const KM_PER_MI = 1.609344;
export declare const FT_PER_M = 3.28084;
export declare const LB_PER_T = 2204.62;
export type Vehicle = {
    heightM: number;
    widthM: number;
    lengthM: number;
    weightT: number;
    propane: boolean;
};
export declare const feetToMeters: (ft: number) => number;
export declare const metersToFeet: (m: number) => number;
export declare const poundsToTonnes: (lb: number) => number;
export declare const tonnesToPounds: (t: number) => number;
/** Rejects nonsense before it reaches the paid router. Returns an error message or null. */
export declare function validateVehicle(v: Partial<Vehicle> | undefined | null): string | null;
/** Valhalla request body: `truck` costing when a vehicle is given, `auto` otherwise. */
export declare function valhallaRequest(points: LatLng[], vehicle?: Vehicle | null): Record<string, unknown>;
/** Decodes a Google-style encoded polyline (Valhalla uses precision 6). Returns [lng, lat] pairs. */
export declare function decodePolyline(str: string, precision?: number): [number, number][];
export type RouteResult = {
    coords: [number, number][];
    distanceMi: number;
    durationMin: number;
};
type ValhallaTrip = {
    trip?: {
        legs?: {
            shape: string;
        }[];
        summary?: {
            length: number;
            time: number;
        };
    };
};
/** Joins every leg's shape into one line (dropping the repeated join point). */
export declare function parseValhalla(data: ValhallaTrip): RouteResult;
type OsrmResponse = {
    routes?: {
        geometry: {
            coordinates: [number, number][];
        };
        distance: number;
        duration: number;
    }[];
};
export declare function parseOsrm(data: OsrmResponse): RouteResult;
type PeliasFeature = {
    geometry: {
        coordinates: [number, number];
    };
    properties: {
        label?: string;
        name?: string;
        country_code?: string;
        country_a?: string;
    };
};
export declare function parsePelias(data: {
    features?: PeliasFeature[];
}): Located[];
export type Restriction = LatLng & {
    id: string;
    name: string;
    kind: string;
    rule: string;
    radius_m: number;
    source_url: string | null;
    verified_at: string | null;
};
export declare function bbox(coords: [number, number][], padDeg?: number): {
    minLng: number;
    minLat: number;
    maxLng: number;
    maxLat: number;
};
/** Restrictions whose radius the route passes through. */
export declare function restrictionsOnRoute<T extends Restriction>(coords: [number, number][], restrictions: T[]): T[];
export declare const RATE_LIMIT_PER_MIN: {
    readonly geocode: 30;
    readonly reverse: 30;
    readonly route: 20;
};
/** Stadia credits logged per successful call. Adjust if the plan prices calls differently. */
export declare const CREDITS_PER_CALL = 1;
export {};
