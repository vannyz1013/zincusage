`three.js` is three.js r187 (MIT, see `three.LICENSE`), cut down to the parts `scene.js` and `people.js` use, so the
office needs no install and no internet. To rebuild it, install `three@0.187.0` and `esbuild` in some other folder and run
`esbuild entry.js --bundle --minify --format=esm --legal-comments=inline --outfile=three.js`, where `entry.js` is:

```js
export { WebGLRenderer, BufferGeometry, BufferAttribute, Matrix4, Scene, OrthographicCamera, Group, Mesh, MeshStandardMaterial, MeshBasicMaterial, BoxGeometry, CylinderGeometry, SphereGeometry, TubeGeometry, CatmullRomCurve3, CapsuleGeometry, ConeGeometry, TorusGeometry, PlaneGeometry, CircleGeometry, CanvasTexture, Color, DirectionalLight, HemisphereLight, PointLight, Raycaster, Vector2, Vector3, PCFSoftShadowMap, SRGBColorSpace, RepeatWrapping, ACESFilmicToneMapping } from 'three';
```
