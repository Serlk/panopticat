/** A bounded, static GLB subset for the approved VEHICLEDEMO preview. */
export const textureFiles = {
  paint: "truck_paint.png",
  orm: "truck_orm.png",
  instruments: "truck_instruments.png",
} as const;
export type TextureKey = keyof typeof textureFiles;
type ResourceKey = TextureKey | "model";
export type Vec3 = [number, number, number];
type RecordValue = Record<string, unknown>;
export type Accessor = {
  offset: number;
  count: number;
  components: number;
  component: 5123 | 5126;
  stride: number;
};

export type Texture = { key: TextureKey; uv: 0 | 1 };
type Material = {
  paint?: Texture;
  orm?: Texture;
  emissive?: Texture;
  color: [number, number, number, number];
  glow: Vec3;
  metal: number;
  roughness: number;
  doubleSided: boolean;
};

type Primitive = {
  position: Accessor;
  normal: Accessor;
  uv: Accessor;
  uv1?: Accessor;
  color?: Accessor;
  indices: Accessor;
  material: Material;
};

type Geometry = {
  data: Uint8Array<ArrayBuffer>;
  meshes: Primitive[][];
  nodes: { mesh: number; transform: Float32Array }[];
  center: Vec3;
  radius: number;
};

function ensure(condition: unknown): asserts condition {
  if (!condition) throw new Error("Unsupported or damaged preview resource");
}

function object(value: unknown): RecordValue {
  ensure(value && typeof value === "object" && !Array.isArray(value));
  return value as RecordValue;
}

function array(value: unknown, limit: number): unknown[] {
  ensure(Array.isArray(value) && value.length <= limit);
  return value;
}

function integer(value: unknown, min: number, max: number): number {
  ensure(
    typeof value === "number" &&
      Number.isSafeInteger(value) &&
      value >= min &&
      value <= max,
  );
  return value;
}

function scalar(value: unknown, min: number, max: number): number {
  ensure(
    typeof value === "number" &&
      Number.isFinite(value) &&
      value >= min &&
      value <= max,
  );
  return value;
}

function tuple<T extends number[]>(
  value: unknown,
  length: number,
  max: number,
): T {
  const values = array(value, length);
  ensure(values.length === length);
  return values.map((value) => scalar(value, -max, max)) as T;
}

function nodeTransform(node: RecordValue): Float32Array {
  const translation = tuple<Vec3>(node.translation ?? [0, 0, 0], 3, 10_000);
  let [x, y, z, w] = tuple<[number, number, number, number]>(
    node.rotation ?? [0, 0, 0, 1],
    4,
    1.001,
  );
  const length = Math.hypot(x, y, z, w);
  ensure(Math.abs(length - 1) < 0.001);
  x /= length;
  y /= length;
  z /= length;
  w /= length;
  return new Float32Array([
    1 - 2 * (y * y + z * z),
    2 * (x * y + z * w),
    2 * (z * x - y * w),
    0,
    2 * (x * y - z * w),
    1 - 2 * (x * x + z * z),
    2 * (y * z + x * w),
    0,
    2 * (z * x + y * w),
    2 * (y * z - x * w),
    1 - 2 * (x * x + y * y),
    0,
    ...translation,
    1,
  ]);
}

export function parseModel(bytes: ArrayBuffer): Geometry {
  const view = new DataView(bytes);
  ensure(bytes.byteLength >= 28 && bytes.byteLength <= 48 * 1024 ** 2);
  ensure(
    view.getUint32(0, true) === 0x46546c67 && view.getUint32(4, true) === 2,
  );
  ensure(
    view.getUint32(8, true) === bytes.byteLength &&
      view.getUint32(16, true) === 0x4e4f534a,
  );
  const jsonLength = integer(view.getUint32(12, true), 4, 1024 ** 2);
  const binStart = 20 + jsonLength + 8;
  ensure(jsonLength % 4 === 0 && binStart <= bytes.byteLength);
  const binLength = view.getUint32(binStart - 8, true);
  ensure(
    view.getUint32(binStart - 4, true) === 0x004e4942 &&
      binLength % 4 === 0 &&
      binStart + binLength === bytes.byteLength,
  );
  const model = object(
    JSON.parse(
      new TextDecoder("utf-8", { fatal: true }).decode(
        new Uint8Array(bytes, 20, jsonLength),
      ),
    ),
  );
  ensure(object(model.asset).version === "2.0");
  for (const key of [
    "extensions",
    "extensionsUsed",
    "extensionsRequired",
    "animations",
    "skins",
  ]) {
    ensure(model[key] === undefined);
  }
  const buffers = array(model.buffers, 1);
  ensure(buffers.length === 1);
  const buffer = object(buffers[0]);
  ensure(buffer.uri === undefined);
  const length = integer(
    buffer.byteLength,
    Math.max(binLength - 3, 1),
    binLength,
  );
  const data = new Uint8Array(bytes, binStart, length);

  const names = Object.entries(textureFiles) as [TextureKey, string][];
  const images = array(model.images, 3).map((value) => {
    const image = object(value);
    const match = names.find(([, filename]) => image.uri === filename);
    ensure(
      match &&
        image.bufferView === undefined &&
        (image.mimeType ?? "image/png") === "image/png",
    );
    return match[0];
  });
  ensure(new Set(images).size === names.length);
  const textures = array(model.textures, 16).map((value) => {
    const texture = object(value);
    ensure(texture.extensions === undefined);
    return images[integer(texture.source, 0, images.length - 1)];
  });
  function texture(info: unknown): Texture | undefined {
    if (info === undefined) return undefined;
    const value = object(info);
    ensure(value.extensions === undefined);
    return {
      key: textures[integer(value.index, 0, textures.length - 1)],
      uv: integer(value.texCoord ?? 0, 0, 1) as 0 | 1,
    };
  }
  const defaultMaterial: Material = {
    color: [1, 1, 1, 1],
    glow: [0, 0, 0],
    metal: 1,
    roughness: 1,
    doubleSided: false,
  };
  const materials = array(model.materials ?? [], 64).map((entry): Material => {
    const material = object(entry);
    ensure(material.extensions === undefined);
    const pbr = object(material.pbrMetallicRoughness ?? {});
    return {
      paint: texture(pbr.baseColorTexture),
      orm: texture(pbr.metallicRoughnessTexture),
      emissive: texture(material.emissiveTexture),
      color: tuple(pbr.baseColorFactor ?? defaultMaterial.color, 4, 1),
      glow: tuple(material.emissiveFactor ?? defaultMaterial.glow, 3, 1),
      metal: scalar(pbr.metallicFactor ?? 1, 0, 1),
      roughness: scalar(pbr.roughnessFactor ?? 1, 0, 1),
      doubleSided: material.doubleSided === true,
    };
  });

  const bufferViews = array(model.bufferViews, 6000);
  const accessors = array(model.accessors, 6000);
  function accessor(
    index: unknown,
    type: string,
    components: number,
    component: 5123 | 5126,
  ): Accessor {
    const input = object(accessors[integer(index, 0, accessors.length - 1)]);
    ensure(
      input.type === type &&
        input.componentType === component &&
        input.sparse === undefined,
    );
    ensure(
      (input.normalized ?? false) === (component === 5123 && type === "VEC4"),
    );
    const storage = object(
      bufferViews[integer(input.bufferView, 0, bufferViews.length - 1)],
    );
    ensure(storage.buffer === 0 && storage.extensions === undefined);
    const size = component === 5126 ? 4 : 2;
    const bytesPerElement = size * components;
    const start = integer(storage.byteOffset ?? 0, 0, length);
    const storedLength = integer(
      storage.byteLength,
      bytesPerElement,
      length - start,
    );
    const offset = integer(
      input.byteOffset ?? 0,
      0,
      storedLength - bytesPerElement,
    );
    const stride = integer(
      storage.byteStride ?? bytesPerElement,
      bytesPerElement,
      252,
    );
    const count = integer(input.count, 1, type === "SCALAR" ? 600_000 : 65_536);
    ensure((start + offset) % size === 0 && stride % size === 0);
    ensure(offset + (count - 1) * stride + bytesPerElement <= storedLength);
    if (type === "SCALAR") ensure(stride === size);
    return { offset: start + offset, count, components, component, stride };
  }

  const bounds: [Vec3, Vec3][] = [];
  let totalVertices = 0;
  let totalIndices = 0;
  let totalPrimitives = 0;
  const meshes = array(model.meshes, 1024).map((value) => {
    const mesh = object(value);
    ensure(mesh.weights === undefined && mesh.extensions === undefined);
    const min: Vec3 = [Infinity, Infinity, Infinity];
    const max: Vec3 = [-Infinity, -Infinity, -Infinity];
    const primitives = array(mesh.primitives, 32).map((entry): Primitive => {
      const primitive = object(entry);
      ensure(
        (primitive.mode ?? 4) === 4 &&
          primitive.extensions === undefined &&
          primitive.targets === undefined,
      );
      const attributes = object(primitive.attributes);
      const position = accessor(attributes.POSITION, "VEC3", 3, 5126);
      const normal = accessor(attributes.NORMAL, "VEC3", 3, 5126);
      const uv = accessor(attributes.TEXCOORD_0, "VEC2", 2, 5126);
      const uv1 =
        attributes.TEXCOORD_1 === undefined
          ? undefined
          : accessor(attributes.TEXCOORD_1, "VEC2", 2, 5126);
      const color =
        attributes.COLOR_0 === undefined
          ? undefined
          : accessor(attributes.COLOR_0, "VEC4", 4, 5123);
      const indices = accessor(primitive.indices, "SCALAR", 1, 5123);
      const material =
        primitive.material === undefined
          ? defaultMaterial
          : materials[integer(primitive.material, 0, materials.length - 1)];
      ensure(indices.count % 3 === 0);
      ensure(
        ++totalPrimitives <= 1000 &&
          (totalVertices += position.count) <= 1_000_000 &&
          (totalIndices += indices.count) <= 3_000_000,
      );
      for (const attribute of [normal, uv, uv1, color])
        ensure(!attribute || attribute.count === position.count);
      ensure(
        uv1 ||
          [material.paint, material.orm, material.emissive].every(
            (map) => map?.uv !== 1,
          ),
      );
      for (let vertex = 0; vertex < position.count; vertex++) {
        for (let axis = 0; axis < 3; axis++) {
          const coord = scalar(
            view.getFloat32(
              binStart + position.offset + vertex * position.stride + axis * 4,
              true,
            ),
            -10_000,
            10_000,
          );
          min[axis] = Math.min(min[axis], coord);
          max[axis] = Math.max(max[axis], coord);
        }
      }
      for (let index = 0; index < indices.count; index++) {
        ensure(
          view.getUint16(binStart + indices.offset + index * 2, true) <
            position.count,
        );
      }
      return { position, normal, uv, uv1, color, indices, material };
    });
    ensure(primitives.length);
    bounds.push([min, max]);
    return primitives;
  });
  const sceneNodes = array(model.nodes, 1024);
  const scenes = array(model.scenes, 16);
  const active = object(
    scenes[integer(model.scene ?? 0, 0, scenes.length - 1)],
  );
  const roots = array(active.nodes, 1024).map((index) =>
    integer(index, 0, sceneNodes.length - 1),
  );
  ensure(roots.length && roots.length === new Set(roots).size);
  const min: Vec3 = [Infinity, Infinity, Infinity];
  const max: Vec3 = [-Infinity, -Infinity, -Infinity];
  let drawIndices = 0;
  const nodes = roots.map((index) => {
    const node = object(sceneNodes[index]);
    for (const key of [
      "children",
      "matrix",
      "scale",
      "skin",
      "extensions",
      "weights",
    ])
      ensure(node[key] === undefined);
    const mesh = integer(node.mesh, 0, meshes.length - 1);
    drawIndices += meshes[mesh].reduce(
      (total, part) => total + part.indices.count,
      0,
    );
    ensure(drawIndices <= 4_000_000);
    const transform = nodeTransform(node);
    const [low, high] = bounds[mesh];
    for (let corner = 0; corner < 8; corner++) {
      const x = corner & 1 ? high[0] : low[0];
      const y = corner & 2 ? high[1] : low[1];
      const z = corner & 4 ? high[2] : low[2];
      for (let axis = 0; axis < 3; axis++) {
        const coordinate =
          x * transform[axis] +
          y * transform[4 + axis] +
          z * transform[8 + axis] +
          transform[12 + axis];
        min[axis] = Math.min(min[axis], coordinate);
        max[axis] = Math.max(max[axis], coordinate);
      }
    }
    return { mesh, transform };
  });
  const center: Vec3 = [
    (min[0] + max[0]) / 2,
    (min[1] + max[1]) / 2,
    (min[2] + max[2]) / 2,
  ];
  const radius =
    Math.hypot(max[0] - min[0], max[1] - min[1], max[2] - min[2]) / 2;
  ensure(radius > 0.00001);
  return { data, meshes, nodes, center, radius };
}

async function download(
  key: ResourceKey,
  revision: string,
  signal: AbortSignal,
): Promise<ArrayBuffer> {
  const model = key === "model";
  const maximum = (model ? 48 : 8) * 1024 ** 2;
  const expectedType = model ? "model/gltf-binary" : "image/png";
  ensure(/^[a-f0-9]{64}$/.test(revision));
  const response = await fetch(
    "/api/vehicledemo/asset/" + key + "?revision=" + revision,
    {
      credentials: "same-origin",
      mode: "same-origin",
      redirect: "error",
      cache: "no-store",
      signal,
    },
  );
  if (!response.ok || response.headers.get("content-type") !== expectedType) {
    await response.body?.cancel();
    throw new Error("Asset unavailable");
  }
  const size = Number(response.headers.get("content-length"));
  if (
    !Number.isSafeInteger(size) ||
    size <= 0 ||
    size > maximum ||
    !response.body
  ) {
    await response.body?.cancel();
    throw new Error("Asset size not approved");
  }
  const result = new Uint8Array(size);
  const reader = response.body.getReader();
  let offset = 0;
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      ensure(offset + value.length <= result.length);
      result.set(value, offset);
      offset += value.length;
    }
  } finally {
    await reader.cancel();
  }
  ensure(offset === result.length);
  return result.buffer;
}

async function decodeTexture(
  key: TextureKey,
  revision: string,
  signal: AbortSignal,
) {
  const bytes = await download(key, revision, signal);
  ensure(bytes.byteLength >= 33);
  const png = new DataView(bytes);
  ensure(png.getUint32(0) === 0x89504e47 && png.getUint32(4) === 0x0d0a1a0a);
  ensure(png.getUint32(8) === 13 && png.getUint32(12) === 0x49484452);
  const width = integer(png.getUint32(16), 1, 2048);
  const height = integer(png.getUint32(20), 1, 2048);
  const bitmap = await createImageBitmap(
    new Blob([bytes], { type: "image/png" }),
    {
      imageOrientation: "none",
      premultiplyAlpha: "none",
      colorSpaceConversion: "none",
    },
  );
  if (signal.aborted || bitmap.width !== width || bitmap.height !== height) {
    bitmap.close();
    throw new Error("Texture dimensions not approved");
  }
  return bitmap;
}

export async function loadModel(revision: string, signal: AbortSignal) {
  const geometry = parseModel(await download("model", revision, signal));
  const images = new Map<TextureKey, ImageBitmap>();
  try {
    for (const key of Object.keys(textureFiles) as TextureKey[]) {
      images.set(key, await decodeTexture(key, revision, signal));
    }
    signal.throwIfAborted();
    return { geometry, images };
  } catch (error) {
    for (const bitmap of images.values()) bitmap.close();
    throw error;
  }
}
