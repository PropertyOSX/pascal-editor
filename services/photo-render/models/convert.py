import zipfile,pickle,io,collections,sys,numpy as np,onnx
from onnx import helper as h,TensorProto as T,numpy_helper as nh
def load(p):
    z=zipfile.ZipFile(p);root=[n for n in z.namelist() if n.endswith('data.pkl')][0][:-8]
    class S:  # storage marker
        pass
    dt={'FloatStorage':np.float32,'HalfStorage':np.float16}
    class U(pickle.Unpickler):
        def find_class(s,m,n):
            if n in dt:return n
            if n=='_rebuild_tensor_v2':return lambda st,off,size,stride,*a:np.lib.stride_tricks.as_strided(st[off:],size,[x*st.itemsize for x in stride]).copy()
            if n=='_rebuild_parameter':return lambda d,*a:d
            if n=='OrderedDict':return collections.OrderedDict
            raise pickle.UnpicklingError(m+n)
        def persistent_load(s,pid):return np.frombuffer(z.read(root+'data/'+pid[2]),dt[pid[1]])
    return U(io.BytesIO(z.read(root+'data.pkl'))).load()
d=load('realesr-general-x4v3.pth');d=d.get('params',d);w=load('realesr-general-wdn-x4v3.pth');w=w.get('params',w)
# half way between the strong and the gentle clean-up, so real texture is kept
d={k:(d[k]*.5+w[k]*.5).astype(np.float32) for k in d}
ks=sorted({int(k.split('.')[1]) for k in d});nodes=[];init=[];cur='x'
for i in ks:
    W=d[f'body.{i}.weight'];o=f't{i}'
    if W.ndim==4:
        init+=[nh.from_array(W,f'w{i}'),nh.from_array(d[f'body.{i}.bias'],f'b{i}')];nodes.append(h.make_node('Conv',[cur,f'w{i}',f'b{i}'],[o],pads=[1]*4,kernel_shape=[3,3]))
    else:
        init.append(nh.from_array(W.reshape(-1,1,1),f'p{i}'));nodes.append(h.make_node('PRelu',[cur,f'p{i}'],[o]))
    cur=o
init.append(nh.from_array(np.array([1,1,4,4],np.float32),'sc'))
nodes+=[h.make_node('DepthToSpace',[cur],['ps'],blocksize=4,mode='CRD'),h.make_node('Resize',['x','','sc'],['near'],mode='nearest',nearest_mode='floor',coordinate_transformation_mode='asymmetric'),h.make_node('Add',['ps','near'],['y'])]
g=h.make_graph(nodes,'srvgg',[h.make_tensor_value_info('x',T.FLOAT,[1,3,None,None])],[h.make_tensor_value_info('y',T.FLOAT,[1,3,None,None])],init)
m=h.make_model(g,opset_imports=[h.make_opsetid('',17)]);m.ir_version=9;onnx.checker.check_model(m);onnx.save(m,'upscale-x4.onnx');print(len(ks),'layers')
