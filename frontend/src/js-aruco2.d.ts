declare module "js-aruco2" {
  export interface Corner {
    x: number;
    y: number;
  }
  export interface Marker {
    id: number;
    corners: [Corner, Corner, Corner, Corner];
    hammingDistance: number;
  }
  export namespace AR {
    class Dictionary {
      constructor(name: string);
      codeList: string[];
      generateSVG(id: number): string;
    }
    class Detector {
      constructor(config?: { dictionaryName?: string; maxHammingDistance?: number });
      detect(image: { width: number; height: number; data: Uint8ClampedArray }): Marker[];
    }
  }
}
