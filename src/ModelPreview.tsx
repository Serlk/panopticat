import { useEffect, useRef, useState } from "react";
import type { T } from "./api";
import {
  loadModel,
  type Accessor,
  type Texture,
  type TextureKey,
  type Vec3,
} from "./model";

const vertexShader =
  "#version 300 es\n" +
  String.raw`
layout(location=0) in vec3 position;
layout(location=1) in vec3 normal;
layout(location=2) in vec2 uv0;
layout(location=3) in vec2 uv1;
layout(location=4) in vec4 color;
uniform mat4 viewProjection, model;
out vec3 worldPosition, worldNormal;
out vec2 tex0, tex1;
out vec4 vertexColor;
void main() {
  vec4 world = model * vec4(position, 1.0);
  worldPosition = world.xyz;
  worldNormal = mat3(model) * normal;
  tex0 = uv0;
  tex1 = uv1;
  vertexColor = color;
  gl_Position = viewProjection * world;
}
`;

const fragmentShader =
  "#version 300 es\n" +
  String.raw`
precision highp float;
in vec3 worldPosition, worldNormal;
in vec2 tex0, tex1;
in vec4 vertexColor;
uniform vec3 eye, emissiveFactor;
uniform vec4 baseColor;
uniform vec2 metalRough;
uniform sampler2D paint, orm, emissive;
uniform ivec3 textureUV;
out vec4 pixel;
vec3 linearRGB(vec3 srgb) { return pow(max(srgb, 0.0), vec3(2.2)); }
void main() {
  vec4 pigment = texture(paint, textureUV.x == 0 ? tex0 : tex1);
  vec3 details = texture(orm, textureUV.y == 0 ? tex0 : tex1).rgb;
  vec3 illum = texture(emissive, textureUV.z == 0 ? tex0 : tex1).rgb;
  vec3 pigmentLinear = linearRGB(pigment.rgb) * max(vertexColor.rgb * baseColor.rgb, 0.0);
  vec3 n = normalize(worldNormal);
  if (!gl_FrontFacing) n = -n;
  vec3 light = normalize(vec3(0.7, 0.95, 0.45));
  vec3 halfVector = normalize(light + normalize(eye - worldPosition));
  float metalness = clamp(metalRough.x * details.b, 0.0, 1.0);
  float roughness = clamp(metalRough.y * details.g, 0.05, 1.0);
  float diffuse = max(dot(n, light), 0.0);
  float highlight = pow(max(dot(n, halfVector), 0.0), mix(90.0, 4.0, roughness));
  vec3 value = pigmentLinear * (0.32 * mix(0.5, 1.0, details.r) + diffuse * (0.64 - 0.26 * metalness));
  value += mix(vec3(0.05), pigmentLinear, metalness) * 0.6 * highlight;
  value += linearRGB(illum) * emissiveFactor;
  pixel = vec4(pow(clamp(value, 0.0, 1.0), vec3(1.0 / 2.2)), 1.0);
}
`;

function needed<T>(item: T | null): T {
  if (item === null) throw new Error("Graphics allocation failed");
  return item;
}

function projection(center: Vec3, eye: Vec3, aspect: number, radius: number) {
  const relative = eye.map((coordinate, index) => coordinate - center[index]);
  const distance = Math.hypot(...relative);
  const [x, y, z] = relative.map((coordinate) => coordinate / distance);
  const flat = Math.hypot(x, z);
  const right: Vec3 = [z / flat, 0, -x / flat];
  const up: Vec3 = [(-x * y) / flat, flat, (-y * z) / flat];
  const dot = (a: Vec3, b: Vec3) => a[0] * b[0] + a[1] * b[1] + a[2] * b[2];
  const scale = 1 / Math.tan(Math.PI / 8);
  const near = radius * 0.02;
  const far = distance + 2 * radius;
  const depth = (far + near) / (near - far);
  const depthOffset = (2 * far * near) / (near - far);
  const cameraZ: Vec3 = [x, y, z];
  return new Float32Array([
    (right[0] * scale) / aspect,
    up[0] * scale,
    x * depth,
    -x,
    (right[1] * scale) / aspect,
    up[1] * scale,
    y * depth,
    -y,
    (right[2] * scale) / aspect,
    up[2] * scale,
    z * depth,
    -z,
    (-dot(right, eye) * scale) / aspect,
    -dot(up, eye) * scale,
    -dot(cameraZ, eye) * depth + depthOffset,
    dot(cameraZ, eye),
  ]);
}

type RenderData = Awaited<ReturnType<typeof loadModel>>;
type Camera = {
  orbit: (x: number, y: number) => void;
  zoom: (direction: number) => void;
  reset: () => void;
  dispose: () => void;
};

function renderer(
  canvas: HTMLCanvasElement,
  { geometry, images }: RenderData,
  failed: () => void,
): Camera {
  const gl = needed(
    canvas.getContext("webgl2", { alpha: false, antialias: true }),
  );
  const program = needed(gl.createProgram());
  const buffers: WebGLBuffer[] = [];
  const vaos: WebGLVertexArrayObject[] = [];
  const textures: WebGLTexture[] = [];
  let observer: ResizeObserver | undefined;
  let frame = 0;
  let disposed = false;
  function dispose() {
    disposed = true;
    cancelAnimationFrame(frame);
    observer?.disconnect();
    for (const vao of vaos) gl.deleteVertexArray(vao);
    for (const buffer of buffers) gl.deleteBuffer(buffer);
    for (const texture of textures) gl.deleteTexture(texture);
    gl.deleteProgram(program);
  }

  function compile(kind: number, source: string) {
    const shader = needed(gl.createShader(kind));
    try {
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS))
        throw new Error("Preview shader unavailable");
      gl.attachShader(program, shader);
    } finally {
      gl.deleteShader(shader);
    }
  }

  let yaw = 0.85;
  let pitch = 0.28;
  let zoomFactor = 1;

  try {
    compile(gl.VERTEX_SHADER, vertexShader);
    compile(gl.FRAGMENT_SHADER, fragmentShader);
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS))
      throw new Error("Preview program unavailable");
    gl.useProgram(program);
    const uniform = (label: string) =>
      needed(gl.getUniformLocation(program, label));
    const cameraMatrix = uniform("viewProjection");
    const modelMatrix = uniform("model");
    const eyePosition = uniform("eye");
    const baseColor = uniform("baseColor");
    const metalRough = uniform("metalRough");
    const glow = uniform("emissiveFactor");
    const texCoords = uniform("textureUV");
    gl.uniform1i(uniform("paint"), 0);
    gl.uniform1i(uniform("orm"), 1);
    gl.uniform1i(uniform("emissive"), 2);

    const vertexBuffer = needed(gl.createBuffer());
    buffers.push(vertexBuffer);
    gl.bindBuffer(gl.ARRAY_BUFFER, vertexBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, geometry.data, gl.STATIC_DRAW);
    const indexBuffer = needed(gl.createBuffer());
    buffers.push(indexBuffer);
    gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
    const indices = geometry.meshes.flatMap((mesh) =>
      mesh.map((part) => part.indices),
    );
    const indexBytes = new Uint8Array(
      indices.reduce((sum, accessor) => sum + accessor.count * 2, 0),
    );
    const offsets = new Map<Accessor, number>();
    let indexOffset = 0;
    for (const accessor of indices) {
      offsets.set(accessor, indexOffset);
      const next = accessor.count * 2;
      indexBytes.set(
        geometry.data.subarray(accessor.offset, accessor.offset + next),
        indexOffset,
      );
      indexOffset += next;
    }
    gl.bufferData(gl.ELEMENT_ARRAY_BUFFER, indexBytes, gl.STATIC_DRAW);

    const primitives = geometry.meshes.map((mesh) =>
      mesh.map((part) => {
        const vao = needed(gl.createVertexArray());
        vaos.push(vao);
        gl.bindVertexArray(vao);
        gl.bindBuffer(gl.ELEMENT_ARRAY_BUFFER, indexBuffer);
        for (const [location, accessor] of [
          part.position,
          part.normal,
          part.uv,
          part.uv1,
          part.color,
        ].entries()) {
          if (!accessor) continue;
          gl.enableVertexAttribArray(location);
          gl.vertexAttribPointer(
            location,
            accessor.components,
            accessor.component,
            accessor.component === gl.UNSIGNED_SHORT,
            accessor.stride,
            accessor.offset,
          );
        }
        return { vao, part };
      }),
    );
    gl.bindVertexArray(null);
    gl.vertexAttrib4f(4, 1, 1, 1, 1);

    function upload(source?: ImageBitmap) {
      const texture = needed(gl.createTexture());
      textures.push(texture);
      gl.bindTexture(gl.TEXTURE_2D, texture);
      if (source) {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          source,
        );
      } else {
        gl.texImage2D(
          gl.TEXTURE_2D,
          0,
          gl.RGBA,
          1,
          1,
          0,
          gl.RGBA,
          gl.UNSIGNED_BYTE,
          new Uint8Array([255, 255, 255, 255]),
        );
      }
      gl.texParameteri(
        gl.TEXTURE_2D,
        gl.TEXTURE_MIN_FILTER,
        gl.LINEAR_MIPMAP_LINEAR,
      );
      gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR);
      gl.generateMipmap(gl.TEXTURE_2D);
      return texture;
    }
    const empty = upload();
    const textureMap = new Map<TextureKey, WebGLTexture>();
    for (const [key, image] of images) textureMap.set(key, upload(image));
    const bind = (channel: number, resource?: Texture) => {
      gl.activeTexture(gl.TEXTURE0 + channel);
      gl.bindTexture(
        gl.TEXTURE_2D,
        resource ? needed(textureMap.get(resource.key) ?? null) : empty,
      );
    };

    function draw() {
      const width = Math.min(
        1600,
        Math.max(
          1,
          Math.round(canvas.clientWidth * Math.min(devicePixelRatio, 2)),
        ),
      );
      const height = Math.min(
        1200,
        Math.max(
          1,
          Math.round(canvas.clientHeight * Math.min(devicePixelRatio, 2)),
        ),
      );
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
        gl.viewport(0, 0, width, height);
      }
      const aspect = width / height;
      const { center, radius, nodes } = geometry;
      const distance = zoomFactor * radius * Math.max(2.04, 3 / aspect);
      const eye: Vec3 = [
        center[0] + distance * Math.sin(yaw) * Math.cos(pitch),
        center[1] + distance * Math.sin(pitch),
        center[2] + distance * Math.cos(yaw) * Math.cos(pitch),
      ];
      gl.clearColor(0.075, 0.09, 0.12, 1);
      gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);
      gl.enable(gl.DEPTH_TEST);
      gl.uniform3fv(eyePosition, eye);
      gl.uniformMatrix4fv(
        cameraMatrix,
        false,
        projection(center, eye, aspect, radius),
      );
      for (const node of nodes) {
        gl.uniformMatrix4fv(modelMatrix, false, node.transform);
        for (const { vao, part } of primitives[node.mesh]) {
          const material = part.material;
          if (material.doubleSided) gl.disable(gl.CULL_FACE);
          else gl.enable(gl.CULL_FACE);
          gl.uniform4fv(baseColor, material.color);
          gl.uniform2f(metalRough, material.metal, material.roughness);
          gl.uniform3fv(glow, material.glow);
          gl.uniform3i(
            texCoords,
            material.paint?.uv ?? 0,
            material.orm?.uv ?? 0,
            material.emissive?.uv ?? 0,
          );
          bind(0, material.paint);
          bind(1, material.orm);
          bind(2, material.emissive);
          gl.bindVertexArray(vao);
          gl.drawElements(
            gl.TRIANGLES,
            part.indices.count,
            gl.UNSIGNED_SHORT,
            offsets.get(part.indices)!,
          );
        }
      }
      gl.bindVertexArray(null);
      if (gl.getError() !== gl.NO_ERROR || gl.isContextLost())
        throw new Error("Preview rendering failed");
    }

    function requestDraw() {
      if (frame || disposed) return;
      frame = requestAnimationFrame(() => {
        frame = 0;
        try {
          draw();
        } catch {
          dispose();
          failed();
        }
      });
    }

    draw();
    observer = new ResizeObserver(requestDraw);
    observer.observe(canvas);
    return {
      orbit(x, y) {
        yaw = (yaw - x) % (2 * Math.PI);
        pitch = Math.max(-1.45, Math.min(1.45, pitch + y));
        requestDraw();
      },
      zoom(direction) {
        zoomFactor = Math.max(
          0.44,
          Math.min(5, zoomFactor * Math.pow(1.25, direction)),
        );
        requestDraw();
      },
      reset() {
        yaw = 0.85;
        pitch = 0.28;
        zoomFactor = 1;
        requestDraw();
      },
      dispose,
    };
  } catch (error) {
    dispose();
    throw error;
  }
}

export default function ModelPreview({
  revision,
  t,
}: {
  revision: string;
  t: T;
}) {
  const canvas = useRef<HTMLCanvasElement>(null);
  const camera = useRef<Camera>(null);
  const pointer = useRef<{ id: number; x: number; y: number }>(null);
  type Status = "loading" | "ready" | "resource" | "graphics";
  const [result, setResult] = useState<{ revision: string; status: Status }>();
  const status = result?.revision === revision ? result.status : "loading";

  useEffect(() => {
    const element = canvas.current;
    if (!element) return;
    const controller = new AbortController();
    const setStatus = (status: Status) => setResult({ revision, status });
    const failGraphics = () => {
      if (!controller.signal.aborted) setStatus("graphics");
    };
    setStatus("loading");
    const lost = () => {
      camera.current?.dispose();
      camera.current = null;
      failGraphics();
    };
    element.addEventListener("webglcontextlost", lost);
    void (async () => {
      try {
        const data = await loadModel(revision, controller.signal);
        try {
          if (controller.signal.aborted) return;
          camera.current = renderer(element, data, failGraphics);
          setStatus("ready");
        } catch {
          failGraphics();
        } finally {
          for (const bitmap of data.images.values()) bitmap.close();
        }
      } catch {
        if (!controller.signal.aborted) setStatus("resource");
      }
    })();
    return () => {
      controller.abort();
      element.removeEventListener("webglcontextlost", lost);
      camera.current?.dispose();
      camera.current = null;
    };
  }, [revision]);

  const message = {
    loading: t("Загрузка модели и текстур…", "Loading model and textures…"),
    ready: t("3D-предпросмотр готов", "3D preview ready"),
    resource: t(
      "Модель или текстуры этой ревизии недоступны либо не прошли проверку. 3D не проверен.",
      "A model or texture for this revision is unavailable or invalid. 3D is unverified.",
    ),
    graphics: t(
      "WebGL2 не смог отрисовать модель. 3D не проверен.",
      "WebGL2 could not render the model. 3D is unverified.",
    ),
  };
  return (
    <div>
      <p role="status" data-preview-status={status}>
        {message[status]}
      </p>
      <canvas
        ref={canvas}
        width={1}
        height={1}
        tabIndex={status === "ready" ? 0 : -1}
        aria-label={t(
          "Модель грузовика. Стрелки вращают, плюс и минус приближают и отдаляют.",
          "Truck model. Arrow keys orbit, plus and minus zoom.",
        )}
        style={{
          display:
            status === "ready" || status === "loading" ? "block" : "none",
          width: "100%",
          height: "min(48vh, 480px)",
          visibility: status === "ready" ? "visible" : "hidden",
          cursor: "grab",
          touchAction: "none",
          borderRadius: "8px",
        }}
        onPointerDown={(event) => {
          if (event.button !== 0 || !camera.current) return;
          event.currentTarget.focus();
          event.currentTarget.setPointerCapture(event.pointerId);
          pointer.current = {
            id: event.pointerId,
            x: event.clientX,
            y: event.clientY,
          };
        }}
        onPointerMove={(event) => {
          const last = pointer.current;
          if (!last || last.id !== event.pointerId) return;
          camera.current?.orbit(
            (event.clientX - last.x) * 0.009,
            (event.clientY - last.y) * 0.009,
          );
          pointer.current = { id: last.id, x: event.clientX, y: event.clientY };
        }}
        onLostPointerCapture={() => {
          pointer.current = null;
        }}
        onKeyDown={(event) => {
          const movement: Record<string, [number, number]> = {
            ArrowLeft: [-0.12, 0],
            ArrowRight: [0.12, 0],
            ArrowUp: [0, -0.12],
            ArrowDown: [0, 0.12],
          };
          const direction = movement[event.key];
          if (direction) camera.current?.orbit(...direction);
          else if (event.key === "+" || event.key === "=")
            camera.current?.zoom(-1);
          else if (event.key === "-") camera.current?.zoom(1);
          else return;
          event.preventDefault();
        }}
      />
      {status === "ready" && (
        <div className="row wrap tools">
          <button type="button" onClick={() => camera.current?.zoom(-1)}>
            {t("Приблизить", "Zoom in")}
          </button>
          <button type="button" onClick={() => camera.current?.zoom(1)}>
            {t("Отдалить", "Zoom out")}
          </button>
          <button type="button" onClick={() => camera.current?.reset()}>
            {t("Сбросить вид", "Reset view")}
          </button>
        </div>
      )}
    </div>
  );
}
