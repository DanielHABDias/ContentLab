import { expect, test, vi } from 'vitest';
import { render, screen, fireEvent, waitFor } from '@testing-library/react';
import { ThumbnailEditor } from './ThumbnailControls';
import { localApi } from './local-api';
import { CINEMA_GRADE } from '../core/thumbnail.js';
vi.mock('./local-api',()=>({localApi:{productionThumbnails:vi.fn().mockResolvedValue({}),openProject:vi.fn().mockResolvedValue({project:{revision:7}})}}));
vi.mock('./ThumbnailLivePreview.jsx',()=>({ThumbnailLivePreview:()=><div data-testid="preview"/>}));
const saved=[{label:'A',text:'O PAI DO',mediaId:'goblin',layout:'palavra',background:'quadrinhos'},{label:'B',text:'VINGANÇA?',mediaId:'peter',layout:'palavra',border:{width:7,radius:24,colors:['#2676E8','#E63946']}}];
const editor=(props={})=>render(<ThumbnailEditor path="/demo" project={{type:'long'}} value={{thumbnailVariants:saved}} media={[]} onChange={()=>{}} onClose={()=>{}} {...props}/>);

test('mudar a borda deB preserva a receita deA; gerarB envia somenteB',async()=>{
 const onChange=vi.fn(),onGenerated=vi.fn();editor({label:'B',onChange,onGenerated});
 fireEvent.change(screen.getByLabelText('Espessura'),{target:{value:'9'}});
 expect(onChange.mock.calls[0][1]).toEqual([saved[0],{...saved[1],border:{...saved[1].border,width:9}}]);
 fireEvent.click(screen.getByRole('button',{name:'Gerar somente B',hidden:true}));
 await waitFor(()=>expect(onGenerated).toHaveBeenCalled());
 expect(localApi.productionThumbnails).toHaveBeenLastCalledWith({path:'/demo',variants:[saved[1]]});
});

test('aguarda gravação dos ajustes antes de permitir gerar',()=>{
 editor({saving:true});
 expect(screen.getByRole('button',{name:'Gerar somente A',hidden:true})).toBeDisabled();
});

test('Look cinematográfico preenche a grade e preserva valores já ajustados',()=>{
 const onChange=vi.fn();const {rerender}=editor({onChange});
 fireEvent.click(screen.getByRole('button',{name:'Look cinematográfico',hidden:true}));
 expect(onChange.mock.calls[0][1][1]).toEqual({...saved[0],grade:{...CINEMA_GRADE,preset:'cinema'}});
 const ajustado=[{...saved[0],grade:{contrast:1.5}},saved[1]];
 rerender(<ThumbnailEditor path="/demo" project={{type:'long'}} value={{thumbnailVariants:ajustado}} media={[]} onChange={onChange} onClose={()=>{}}/>);
 fireEvent.click(screen.getByRole('button',{name:'Look cinematográfico',hidden:true}));
 expect(onChange.mock.calls[1][1][1].grade).toEqual({...CINEMA_GRADE,contrast:1.5,preset:'cinema'});
 fireEvent.click(screen.getByRole('button',{name:'Remover filtro',hidden:true}));
 expect(onChange.mock.calls[2][1][1].grade).toBeUndefined();
});

test('layout HQ mostra o campo de pergunta e grava a caixa',()=>{
 const onChange=vi.fn();editor({onChange});
 expect(screen.queryByLabelText('Pergunta',{selector:'input'})).toBeNull();
 fireEvent.change(screen.getByLabelText('Composição'),{target:{value:'hq'}});
 expect(onChange.mock.calls[0][1][1].layout).toBe('hq');
});

test('layout HQ já salvo exibe pergunta e controles das duas caixas; gerar não exige pergunta',()=>{
 const hq=[{label:'A',text:'AFIRMAÇÃO',mediaId:'m',layout:'hq'}];
 editor({value:{thumbnailVariants:hq}});
 expect(screen.getByLabelText('Pergunta',{selector:'input'})).toBeInTheDocument();
 expect(screen.getByText('Caixa da afirmação')).toBeInTheDocument();
 expect(screen.getByText('Caixa da pergunta')).toBeInTheDocument();
 expect(screen.getByRole('button',{name:'Gerar somente A',hidden:true})).toBeEnabled();
});

test('Esc fecha o editor',()=>{
 const onClose=vi.fn();editor({onClose});
 fireEvent.keyDown(screen.getByRole('dialog',{hidden:true}),{key:'Escape'});
 expect(onClose).toHaveBeenCalledTimes(1);
 expect(screen.getByText('Prévia aproximada; o PNG gerado é a referência.')).toBeInTheDocument();
});
