/** Everything that glows in the opening of a daily box: the vortex, the burst and the sparks, drawn by the graphics card. */
import type { ShowFrame } from "./boxShow";

type Rgb = readonly [number, number, number];
export interface Light extends ShowFrame {
  /** Seconds; only for what moves on its own. */
  time: number;
  /** Seconds times charge, added up: how far the vortex has turned. Only grows, however the charge moves. */
  spin: number;
  /** In CSS pixels from the top left corner of the canvas. */
  center: readonly [number, number];
  /** The person's two colours and the colour of the moment. */
  a: Rgb;
  b: Rgb;
  glow: Rgb;
  /** 0 common to 1 legendary: how much there is of everything after the burst. */
  power: number;
}

/** One unit of the drawing in CSS pixels; the card is 1.27 units wide. */
const UNIT = 300;
const SPARKS = 2600;
const HEAD = `#version 300 es
precision highp float;
uniform vec2 R,C;uniform float U,T,spin,charge,suck,burst,pulse,power;uniform vec3 A,B,K;
`;
const SKY = `${HEAD}out vec4 O;
float h3(vec3 p){p=fract(p*vec3(.1031,.1030,.0973));p+=dot(p,p.yzx+33.33);return fract((p.x+p.y)*p.z);}
float n3(vec3 p){vec3 i=floor(p),f=fract(p);f=f*f*(3.-2.*f);return mix(mix(mix(h3(i),h3(i+vec3(1,0,0)),f.x),mix(h3(i+vec3(0,1,0)),h3(i+vec3(1,1,0)),f.x),f.y),mix(mix(h3(i+vec3(0,0,1)),h3(i+vec3(1,0,1)),f.x),mix(h3(i+vec3(0,1,1)),h3(i+vec3(1,1,1)),f.x),f.y),f.z);}
float f3(vec3 p){float a=.5,s=0.;for(int i=0;i<4;i++){s+=a*n3(p);p=p.yzx*2.03+1.7;a*=.5;}return s;}
float box(vec2 p){vec2 d=abs(p)-vec2(.60,.44);return length(max(d,0.))+min(max(d.x,d.y),0.)-.03;}
void main(){
  vec2 p=(gl_FragCoord.xy-C)/U;float r=length(p);vec2 dir=p/max(r,1e-3);float live=1.-suck;vec3 c=vec3(0);
  float ring=3.6*(1.-exp(-max(burst,0.)*1.7)),after=burst<0.?0.:1.-exp(-burst*2.6);
  // The wave bends what is behind it.
  float d=r-ring;vec2 q=p;if(burst>=0.)q-=dir*exp(-d*d*40.)*.30*exp(-burst*1.4);
  float mist=f3(vec3(q*1.15,T*.05)),side=smoothstep(-.9,.9,q.x+.35*(mist-.5));
  c+=mix(A,B,side)*pow(mist,3.)*(.20+.30*charge*live+.25*after);
  if(burst<0.){
    // Light drawn in: noise in turning rings, so that it never shows a seam.
    float l=log(r+.03),t=T*.35+spin*1.3;vec2 turn=vec2(cos(l*1.7+t),sin(l*1.7+t));vec2 e=mat2(turn.x,-turn.y,turn.y,turn.x)*dir;
    float arms=f3(vec3(e*1.9,l*1.5+T*.5+spin*2.)),fine=n3(vec3(e*7.,l*3.4+T*3.));
    float v=smoothstep(.40,.74,arms)*(.45+.9*fine)*exp(-r*.95)*smoothstep(.10,.5,r);
    c+=mix(mix(A,B,.5+.5*e.x),K,.72)*v*charge*charge*2.5*live;
    float ray=pow(n3(vec3(dir*4.2,T*.5)),3.)*1.6+pow(n3(vec3(dir*13.,T*.8)),5.)*1.4;
    c+=K*ray*exp(-r*1.45)*charge*charge*1.7*live;
    c+=mix(K,vec3(1.),.45)*exp(-r*r*mix(16.,5.5,charge))*charge*1.15*live;
    // Each beat sends out one soft wave.
    float w=r-pulse*2.6;c+=K*exp(-w*w*90.)*exp(-pulse*2.8)*1.5*live;c+=K*exp(-pulse*7.)*exp(-r*1.2)*.55*live;
    // What is left in the dark: one point and a thin line.
    float s=suck*suck;c+=mix(K,vec3(1.),.7)*(exp(-r*r*1500.)*2.6+exp(-abs(p.y)*190.)*exp(-abs(p.x)*mix(9.,2.2,s))*.9)*s;
  }else{
    float b=box(p),away=max(b,0.);
    // The card stands before the light like the Moon before the Sun.
    float s1=f3(vec3(dir*3.,T*.10)),s2=n3(vec3(dir*11.,T*.16)),s3=n3(vec3(dir*34.,T*.22+r*.4));
    float len=.35+1.5*pow(smoothstep(.28,.72,s1),1.5),st=.35+.85*smoothstep(.25,.8,s2)+.35*s3;
    float cor=exp(-away/(len*.42))*st*mix(.30,1.,power)+exp(-away*9.)*mix(.55,1.,power);
    c+=mix(K,vec3(1.),.45*exp(-away*7.))*cor*after*(1.+2.2*exp(-burst*2.4))*.85;
    // The wave, split into colours at its edge.
    vec3 w=vec3(d-.035,d,d+.035);c+=(exp(-w*w*260.)*1.5+exp(-abs(w)*7.)*step(w,vec3(0))*.20)*mix(vec3(1.),K,.5)*exp(-burst*1.5)*(.7+.6*power);
    float ray=pow(n3(vec3(dir*6.,2.)),2.)+pow(n3(vec3(dir*21.,5.)),3.);c+=mix(K,vec3(1.),.4)*ray*exp(-burst*3.4)*exp(-r*.55)*2.6;
    c+=mix(vec3(1.),K,smoothstep(0.,.35,burst))*exp(-burst*8.)*exp(-r*.42)*1.9;
  }
  c=c/(1.+c*.42);c+=vec3(.020,.025,.029)*(1.-.7*suck*step(burst,0.));c*=1.-.25*smoothstep(1.2,3.6,r);
  c+=(h3(vec3(gl_FragCoord.xy,fract(T)*91.))-.5)*.016;O=vec4(c,1);
}`;
const SPARK = `${HEAD}out vec2 at;out vec4 tint;
float h(float n){return fract(sin(n*12.9898+4.137)*43758.5453);}
vec2 gather(float s,float s2,float s3,float k){float w=pow(k,1.7);float a=s*6.2832+w*(2.2+2.*s2);return vec2(cos(a),sin(a))*mix(1.5+1.7*s3,.10,w)*(1.-.94*suck);}
vec2 fly(float s,float s2,float s3,float t){float a=s*6.2832,v=mix(.5,8.5,pow(s2,2.2))*(.72+.5*power);return vec2(cos(a),sin(a))*(.12+v*(1.-exp(-t*2.6))/2.6)+vec2(.05*sin(t*2.+s3*40.),-.16*t*t*(.3+s3));}
void main(){
  float i=float(gl_InstanceID),s=h(i),s2=h(i+.31),s3=h(i+.73),s4=h(i+.57);vec2 p,o;float light,size=mix(.9,2.6,s4*s4);
  if(burst<0.){
    float k=fract(s4+T*(.10+.16*s2)+spin*.55*(.4+s2));p=gather(s,s2,s3,k);o=gather(s,s2,s3,max(k-.012-.03*charge,0.));
    light=(.10+1.1*charge)*smoothstep(0.,.25,k)*smoothstep(1.,.88,k)*step(s3,.10+.9*charge)*(1.-suck*suck);
  }else if(s4<.10+.16*power){
    // Dust that stays in the light behind the card.
    float k=fract(s+T*.045*(.5+s2));p=vec2((s3-.5)*4.6+.12*sin(T*.5+s*30.),mix(-1.5,1.6,k));o=p-vec2(0.,.006);
    light=smoothstep(0.,.2,k)*smoothstep(1.,.6,k)*(1.-exp(-burst*1.2))*(.35+.65*sin(T*(1.+2.*s2)+s*40.))*.8;
  }else{
    p=fly(s,s2,s3,burst);o=fly(s,s2,s3,max(burst-.045,0.));float life=.7+2.6*s3*(.55+.6*power);
    light=pow(max(0.,1.-burst/life),1.4)*step(h(i+.9),.40+.6*power)*1.5*(.75+.25*sin(burst*30.*s2+s*50.));
  }
  vec2 v=(p-o)*U;float l=length(v);vec2 dir=l>.01?v/l:vec2(1,0),side=vec2(-dir.y,dir.x);float w=size*U/300.*1.6;
  at=vec2(gl_VertexID&1,gl_VertexID>>1)*2.-1.;
  vec2 px=C+p*U-dir*l*.5+dir*at.x*(l*.5+w)+side*at.y*w;
  float white=h(i+.17);tint=vec4(mix(white<.25?mix(A,B,s3):K,vec3(1.),white>.72?.75:.15),light);
  gl_Position=vec4(px/R*2.-1.,0,1);if(light<=.004)gl_Position=vec4(2,2,2,1);
}`;
const DOT = `#version 300 es
precision mediump float;in vec2 at;in vec4 tint;out vec4 O;
void main(){float a=exp(-at.y*at.y*4.5)*(1.-at.x*at.x);O=vec4(tint.rgb*tint.a*a*a,0);}`;
const SCREEN = `#version 300 es
void main(){vec2 p=vec2((gl_VertexID<<1)&2,gl_VertexID&2);gl_Position=vec4(p*2.-1.,0,1);}`;

const NUMBERS = ["T", "spin", "charge", "suck", "burst", "pulse", "power"] as const;

export interface BoxLight {
  draw(light: Light): void;
  dispose(): void;
}

/** Null where the web view has no WebGL 2: the heart and the card then move without the light. */
export function createBoxLight(canvas: HTMLCanvasElement): BoxLight | null {
  const gl = canvas.getContext("webgl2", { alpha: false, antialias: false, powerPreference: "high-performance" });
  if (!gl) return null;
  const build = (vertex: string, fragment: string) => {
    const program = gl.createProgram();
    for (const [type, source] of [
      [gl.VERTEX_SHADER, vertex],
      [gl.FRAGMENT_SHADER, fragment],
    ] as const) {
      const shader = gl.createShader(type)!;
      gl.shaderSource(shader, source);
      gl.compileShader(shader);
      gl.attachShader(program, shader);
      gl.deleteShader(shader);
    }
    gl.linkProgram(program);
    if (!gl.getProgramParameter(program, gl.LINK_STATUS)) return null;
    return { program, at: (name: string) => gl.getUniformLocation(program, name) };
  };
  const sky = build(SCREEN, SKY);
  const sparks = build(SPARK, DOT);
  if (!sky || !sparks) return null;

  // Sharp enough for light without edges; a slow card gets fewer pixels.
  let scale = Math.min(1, 1600 / Math.max(1, canvas.clientWidth));
  let last = 0;
  let slow = 0;
  const watchSpeed = () => {
    const now = performance.now();
    const took = now - last;
    last = now;
    slow = took > 24 && took < 200 ? slow + 1 : Math.max(0, slow - 1);
    if (slow > 12 && scale > 0.4) {
      scale *= 0.7;
      slow = 0;
    }
  };

  return {
    draw(light) {
      watchSpeed();
      const width = Math.max(1, Math.round(canvas.clientWidth * scale));
      const height = Math.max(1, Math.round(canvas.clientHeight * scale));
      if (canvas.width !== width || canvas.height !== height) Object.assign(canvas, { width, height });
      gl.viewport(0, 0, width, height);
      const values = { ...light, T: light.time };
      for (const { program, at } of [sky, sparks]) {
        gl.useProgram(program);
        gl.uniform2f(at("R"), width, height);
        gl.uniform2f(at("C"), light.center[0] * scale, height - light.center[1] * scale);
        gl.uniform1f(at("U"), UNIT * scale);
        for (const name of NUMBERS) gl.uniform1f(at(name), values[name]);
        gl.uniform3f(at("A"), ...light.a);
        gl.uniform3f(at("B"), ...light.b);
        gl.uniform3f(at("K"), ...light.glow);
        if (program === sky.program) {
          gl.disable(gl.BLEND);
          gl.drawArrays(gl.TRIANGLES, 0, 3);
        } else {
          gl.enable(gl.BLEND);
          gl.blendFunc(gl.ONE, gl.ONE);
          gl.drawArraysInstanced(gl.TRIANGLE_STRIP, 0, 4, SPARKS);
        }
      }
    },
    dispose() {
      gl.deleteProgram(sky.program);
      gl.deleteProgram(sparks.program);
    },
  };
}
