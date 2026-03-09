import React, { useState, useEffect } from 'react';
import { FileSignature, Upload, ShieldCheck, History, LogOut, User, FileText, CheckCircle, XCircle } from 'lucide-react';
import SignatureCanvas from 'react-signature-canvas';
import ReactQuill from 'react-quill';
import 'react-quill/dist/quill.snow.css';
import html2pdf from 'html2pdf.js';
import { Document, Page, pdfjs } from 'react-pdf';
import 'react-pdf/dist/Page/AnnotationLayer.css';
import 'react-pdf/dist/Page/TextLayer.css';

pdfjs.GlobalWorkerOptions.workerSrc = `//unpkg.com/pdfjs-dist@${pdfjs.version}/build/pdf.worker.min.mjs`;

// Utility to generate RSA key pair
async function generateKeyPair() {
  const keyPair = await window.crypto.subtle.generateKey(
    {
      name: "RSASSA-PKCS1-v1_5",
      modulusLength: 2048,
      publicExponent: new Uint8Array([1, 0, 1]),
      hash: "SHA-256",
    },
    true,
    ["sign", "verify"]
  );
  return keyPair;
}

async function exportPublicKey(key: CryptoKey) {
  const exported = await window.crypto.subtle.exportKey("spki", key);
  const exportedAsString = String.fromCharCode.apply(null, new Uint8Array(exported) as any);
  const exportedAsBase64 = window.btoa(exportedAsString);
  return `-----BEGIN PUBLIC KEY-----\n${exportedAsBase64}\n-----END PUBLIC KEY-----`;
}

async function signData(privateKey: CryptoKey, data: string) {
  const encoder = new TextEncoder();
  const signature = await window.crypto.subtle.sign(
    "RSASSA-PKCS1-v1_5",
    privateKey,
    encoder.encode(data)
  );
  const exportedAsString = String.fromCharCode.apply(null, new Uint8Array(signature) as any);
  return window.btoa(exportedAsString);
}

function PdfViewer({ url }: { url: string }) {
  const [numPages, setNumPages] = useState<number>();
  const [pageNumber, setPageNumber] = useState<number>(1);

  function onDocumentLoadSuccess({ numPages }: { numPages: number }): void {
    setNumPages(numPages);
    setPageNumber(1);
  }

  return (
    <div className="flex flex-col items-center bg-gray-100 p-4 rounded-lg overflow-auto h-full">
      <Document file={url} onLoadSuccess={onDocumentLoadSuccess} className="shadow-lg">
        <Page pageNumber={pageNumber} renderTextLayer={false} renderAnnotationLayer={false} width={500} />
      </Document>
      {numPages && numPages > 1 && (
        <div className="flex items-center space-x-4 mt-4">
          <button
            disabled={pageNumber <= 1}
            onClick={() => setPageNumber(p => p - 1)}
            className="px-3 py-1 bg-white border rounded disabled:opacity-50"
          >
            Previous
          </button>
          <p className="text-sm">
            Page {pageNumber} of {numPages}
          </p>
          <button
            disabled={pageNumber >= numPages}
            onClick={() => setPageNumber(p => p + 1)}
            className="px-3 py-1 bg-white border rounded disabled:opacity-50"
          >
            Next
          </button>
        </div>
      )}
    </div>
  );
}

export default function App() {
  const [token, setToken] = useState<string | null>(localStorage.getItem('token'));
  const [user, setUser] = useState<any>(JSON.parse(localStorage.getItem('user') || 'null'));
  const [view, setView] = useState<'login' | 'dashboard' | 'verify' | 'audit'>('login');

  useEffect(() => {
    if (token) setView('dashboard');
  }, [token]);

  const handleLogout = () => {
    localStorage.removeItem('token');
    localStorage.removeItem('user');
    setToken(null);
    setUser(null);
    setView('login');
  };

  if (!token) {
    return <AuthView setToken={setToken} setUser={setUser} setView={setView} />;
  }

  return (
    <div className="min-h-screen bg-gray-50 flex flex-col">
      <nav className="bg-white shadow-sm border-b border-gray-200">
        <div className="max-w-7xl mx-auto px-4 sm:px-6 lg:px-8">
          <div className="flex justify-between h-16">
            <div className="flex items-center space-x-8">
              <div className="flex-shrink-0 flex items-center text-indigo-600 font-bold text-xl">
                <ShieldCheck className="h-8 w-8 mr-2" />
                SecureSign
              </div>
              <div className="hidden sm:ml-6 sm:flex sm:space-x-8">
                <button onClick={() => setView('dashboard')} className={`${view === 'dashboard' ? 'border-indigo-500 text-gray-900' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'} inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium`}>
                  Documents
                </button>
                <button onClick={() => setView('verify')} className={`${view === 'verify' ? 'border-indigo-500 text-gray-900' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'} inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium`}>
                  Verify
                </button>
                <button onClick={() => setView('audit')} className={`${view === 'audit' ? 'border-indigo-500 text-gray-900' : 'border-transparent text-gray-500 hover:border-gray-300 hover:text-gray-700'} inline-flex items-center px-1 pt-1 border-b-2 text-sm font-medium`}>
                  Audit Logs
                </button>
              </div>
            </div>
            <div className="flex items-center">
              <div className="flex items-center text-sm text-gray-500 mr-4">
                <User className="h-5 w-5 mr-1" />
                {user?.username}
              </div>
              <button onClick={handleLogout} className="text-gray-500 hover:text-gray-700">
                <LogOut className="h-5 w-5" />
              </button>
            </div>
          </div>
        </div>
      </nav>

      <main className="flex-1 max-w-7xl w-full mx-auto py-6 sm:px-6 lg:px-8">
        {view === 'dashboard' && <Dashboard token={token} />}
        {view === 'verify' && <VerifyView />}
        {view === 'audit' && <AuditView token={token} />}
      </main>
    </div>
  );
}

function AuthView({ setToken, setUser, setView }: any) {
  const [isLogin, setIsLogin] = useState(true);
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [error, setError] = useState('');

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    try {
      if (isLogin) {
        const res = await fetch('/api/auth/login', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        localStorage.setItem('token', data.token);
        localStorage.setItem('user', JSON.stringify(data.user));
        setToken(data.token);
        setUser(data.user);
        setView('dashboard');
      } else {
        // Register flow: generate key pair
        const keyPair = await generateKeyPair();
        const publicKeyPem = await exportPublicKey(keyPair.publicKey);
        
        // Store private key in IndexedDB (simplified here using a global/local storage for demo, 
        // in production use IndexedDB to prevent extraction)
        // For this prototype, we'll export it and store in localStorage (NOT SECURE FOR PROD, but works for demo)
        const exportedPriv = await window.crypto.subtle.exportKey("pkcs8", keyPair.privateKey);
        const privAsString = String.fromCharCode.apply(null, new Uint8Array(exportedPriv) as any);
        localStorage.setItem('privateKey', window.btoa(privAsString));

        const res = await fetch('/api/auth/register', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, publicKey: publicKeyPem })
        });
        const data = await res.json();
        if (!res.ok) throw new Error(data.error);
        setIsLogin(true);
        setError('Registration successful. Please login.');
      }
    } catch (err: any) {
      setError(err.message);
    }
  };

  return (
    <div className="min-h-screen flex items-center justify-center bg-gray-50 py-12 px-4 sm:px-6 lg:px-8">
      <div className="max-w-md w-full space-y-8 bg-white p-8 rounded-xl shadow-md">
        <div>
          <ShieldCheck className="mx-auto h-12 w-12 text-indigo-600" />
          <h2 className="mt-6 text-center text-3xl font-extrabold text-gray-900">
            {isLogin ? 'Sign in to your account' : 'Create an account'}
          </h2>
        </div>
        <form className="mt-8 space-y-6" onSubmit={handleSubmit}>
          {error && <div className="text-red-500 text-sm text-center">{error}</div>}
          <div className="rounded-md shadow-sm -space-y-px">
            <div>
              <input type="text" required value={username} onChange={e => setUsername(e.target.value)} className="appearance-none rounded-none relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 rounded-t-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 focus:z-10 sm:text-sm" placeholder="Username" />
            </div>
            <div>
              <input type="password" required value={password} onChange={e => setPassword(e.target.value)} className="appearance-none rounded-none relative block w-full px-3 py-2 border border-gray-300 placeholder-gray-500 text-gray-900 rounded-b-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500 focus:z-10 sm:text-sm" placeholder="Password" />
            </div>
          </div>
          <div>
            <button type="submit" className="group relative w-full flex justify-center py-2 px-4 border border-transparent text-sm font-medium rounded-md text-white bg-indigo-600 hover:bg-indigo-700 focus:outline-none focus:ring-2 focus:ring-offset-2 focus:ring-indigo-500">
              {isLogin ? 'Sign in' : 'Register'}
            </button>
          </div>
        </form>
        <div className="text-center">
          <button onClick={() => setIsLogin(!isLogin)} className="text-sm text-indigo-600 hover:text-indigo-500">
            {isLogin ? 'Need an account? Register' : 'Already have an account? Sign in'}
          </button>
        </div>
      </div>
    </div>
  );
}

function UploadModal({ token, onClose, onSuccess }: any) {
  const [file, setFile] = useState<File | null>(null);
  const [documentType, setDocumentType] = useState('');
  const [department, setDepartment] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleUpload = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!file) {
      setError('Please select a file');
      return;
    }
    
    setLoading(true);
    setError('');
    
    const formData = new FormData();
    formData.append('file', file);
    formData.append('documentType', documentType);
    formData.append('department', department);
    formData.append('expirationDate', expirationDate);
    
    try {
      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onSuccess();
    } catch (err: any) {
      setError(err.message);
      setLoading(false);
    }
  };

  return (
    <div className="fixed inset-0 bg-black bg-opacity-50 flex items-center justify-center z-50">
      <div className="bg-white rounded-xl p-6 w-full max-w-md">
        <h2 className="text-xl font-bold mb-4">Upload Document</h2>
        {error && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-md text-sm">{error}</div>}
        <form onSubmit={handleUpload} className="space-y-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">PDF File</label>
            <input type="file" accept="application/pdf" required onChange={e => setFile(e.target.files?.[0] || null)} className="w-full" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Document Type</label>
            <input type="text" value={documentType} onChange={e => setDocumentType(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md" placeholder="e.g., Contract" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Department</label>
            <input type="text" value={department} onChange={e => setDepartment(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md" placeholder="e.g., HR" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Expiration Date</label>
            <input type="date" value={expirationDate} onChange={e => setExpirationDate(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md" />
          </div>
          <div className="flex justify-end space-x-3 mt-6">
            <button type="button" onClick={onClose} className="px-4 py-2 text-gray-600 hover:bg-gray-100 rounded-md">Cancel</button>
            <button type="submit" disabled={loading} className="px-4 py-2 bg-indigo-600 text-white rounded-md hover:bg-indigo-700 disabled:opacity-50">
              {loading ? 'Uploading...' : 'Upload'}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

function Dashboard({ token }: { token: string }) {
  const [documents, setDocuments] = useState<any[]>([]);
  const [signingDoc, setSigningDoc] = useState<any>(null);
  const [creatingDoc, setCreatingDoc] = useState(false);
  const [showUploadModal, setShowUploadModal] = useState(false);

  const fetchDocs = async () => {
    const res = await fetch('/api/documents', { headers: { Authorization: `Bearer ${token}` } });
    if (res.ok) setDocuments(await res.json());
  };

  useEffect(() => { fetchDocs(); }, []);

  if (signingDoc) {
    return <SignDocumentView doc={signingDoc} token={token} onBack={() => { setSigningDoc(null); fetchDocs(); }} />;
  }

  if (creatingDoc) {
    return <CreateDocumentView token={token} onBack={() => { setCreatingDoc(false); fetchDocs(); }} />;
  }

  return (
    <div className="space-y-6">
      <div className="flex justify-between items-center">
        <h1 className="text-2xl font-bold text-gray-900">Documents</h1>
        <div className="flex space-x-4">
          <button onClick={() => setCreatingDoc(true)} className="bg-white border border-gray-300 text-gray-700 px-4 py-2 rounded-md hover:bg-gray-50 flex items-center">
            <FileText className="h-5 w-5 mr-2" />
            Create Template
          </button>
          <button onClick={() => setShowUploadModal(true)} className="bg-indigo-600 text-white px-4 py-2 rounded-md hover:bg-indigo-700 flex items-center">
            <Upload className="h-5 w-5 mr-2" />
            Upload PDF
          </button>
        </div>
      </div>
      {showUploadModal && <UploadModal token={token} onClose={() => setShowUploadModal(false)} onSuccess={() => { setShowUploadModal(false); fetchDocs(); }} />}
      <div className="bg-white shadow overflow-hidden sm:rounded-md">
        <ul className="divide-y divide-gray-200">
          {documents.map(doc => (
            <li key={doc.id} className="px-6 py-4 flex items-center justify-between">
              <div className="flex items-center">
                <FileText className="h-6 w-6 text-gray-400 mr-3" />
                <div>
                  <p className="text-sm font-medium text-gray-900">{doc.filename}</p>
                  <div className="flex items-center space-x-3 mt-1">
                    <p className="text-xs text-gray-500">{new Date(doc.created_at).toLocaleString()}</p>
                    {doc.document_type && <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full">{doc.document_type}</span>}
                    {doc.department && <span className="text-xs px-2 py-0.5 bg-gray-100 text-gray-600 rounded-full">{doc.department}</span>}
                    {doc.expiration_date && <span className="text-xs px-2 py-0.5 bg-red-50 text-red-600 rounded-full">Exp: {doc.expiration_date}</span>}
                  </div>
                </div>
              </div>
              <div className="flex items-center space-x-4">
                <span className={`px-2 inline-flex text-xs leading-5 font-semibold rounded-full ${doc.status === 'signed' ? 'bg-green-100 text-green-800' : 'bg-yellow-100 text-yellow-800'}`}>
                  {doc.status}
                </span>
                {doc.status === 'pending' && (
                  <button onClick={() => setSigningDoc(doc)} className="text-indigo-600 hover:text-indigo-900 text-sm font-medium">
                    Sign
                  </button>
                )}
                {doc.status === 'signed' && (
                  <a href={`/api/documents/${doc.id}/download?token=${token}`} className="text-indigo-600 hover:text-indigo-900 text-sm font-medium" download>
                    Download
                  </a>
                )}
              </div>
            </li>
          ))}
          {documents.length === 0 && (
            <li className="px-6 py-8 text-center text-gray-500">No documents found. Upload one to get started.</li>
          )}
        </ul>
      </div>
    </div>
  );
}

function SignDocumentView({ doc, token, onBack }: any) {
  const sigCanvas = React.useRef<any>(null);
  const [step, setStep] = useState(1);
  const [sessionData, setSessionData] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);
  const [originalPdfUrl, setOriginalPdfUrl] = useState<string | null>(null);
  const [previewPdfUrl, setPreviewPdfUrl] = useState<string | null>(null);

  useEffect(() => {
    let url: string | null = null;
    fetch(`/api/documents/${doc.id}/view`, {
      headers: { Authorization: `Bearer ${token}` }
    })
      .then(res => res.blob())
      .then(blob => {
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        url = URL.createObjectURL(pdfBlob);
        setOriginalPdfUrl(url);
      });
    return () => {
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc.id, token]);

  const handlePrepareSign = async () => {
    if (sigCanvas.current?.isEmpty()) {
      setError('Please provide a visual signature.');
      return;
    }
    setLoading(true);
    setError('');
    const visualSignature = sigCanvas.current.getCanvas().toDataURL('image/png');
    
    try {
      const res = await fetch(`/api/documents/${doc.id}/prepare-sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ visualSignature })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setSessionData(data);
      
      // Fetch preview PDF
      const previewRes = await fetch(`/api/documents/${doc.id}/preview-sign/${data.sessionId}`, {
        headers: { Authorization: `Bearer ${token}` }
      });
      if (previewRes.ok) {
        const blob = await previewRes.blob();
        const pdfBlob = new Blob([blob], { type: 'application/pdf' });
        const url = URL.createObjectURL(pdfBlob);
        setPreviewPdfUrl(url);
      }
      
      setStep(2);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  const handleFinalizeSign = async () => {
    setLoading(true);
    setError('');
    try {
      // Load private key from localStorage
      const privB64 = localStorage.getItem('privateKey');
      if (!privB64) throw new Error('Private key not found on this device. Cannot sign.');
      
      const privStr = window.atob(privB64);
      const privBytes = new Uint8Array(privStr.length);
      for (let i = 0; i < privStr.length; i++) privBytes[i] = privStr.charCodeAt(i);
      
      const privateKey = await window.crypto.subtle.importKey(
        "pkcs8",
        privBytes,
        { name: "RSASSA-PKCS1-v1_5", hash: "SHA-256" },
        false,
        ["sign"]
      );

      // Sign: hash + nonce
      const dataToSign = sessionData.documentHash + sessionData.nonce;
      const signature = await signData(privateKey, dataToSign);

      const res = await fetch(`/api/documents/${doc.id}/sign`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${token}` },
        body: JSON.stringify({ sessionId: sessionData.sessionId, signature })
      });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      
      setStep(4);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto bg-white p-8 rounded-xl shadow-sm border border-gray-200">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Sign Document</h2>
        <button onClick={onBack} className="text-gray-500 hover:text-gray-700">Cancel</button>
      </div>
      
      <div className="mb-6 p-4 bg-gray-50 rounded-lg flex items-center">
        <FileText className="h-8 w-8 text-indigo-500 mr-4" />
        <div>
          <p className="font-medium text-gray-900">{doc.filename}</p>
          <p className="text-sm text-gray-500">Please review the document and provide your signature below.</p>
        </div>
      </div>

      {(step === 1 ? originalPdfUrl : previewPdfUrl) && (
        <div className="mb-6 border border-gray-300 rounded-lg overflow-hidden h-96">
          <PdfViewer url={step === 1 ? originalPdfUrl! : previewPdfUrl!} />
        </div>
      )}

      {error && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-md text-sm">{error}</div>}

      {step === 1 && (
        <div className="space-y-6">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-2">Visual Signature (Pen/Stylus)</label>
            <div className="border-2 border-dashed border-gray-300 rounded-lg bg-white">
              <SignatureCanvas ref={sigCanvas} canvasProps={{ className: 'w-full h-48 rounded-lg' }} />
            </div>
            <button onClick={() => sigCanvas.current?.clear()} className="mt-2 text-sm text-gray-500 hover:text-gray-700">Clear</button>
          </div>
          <div className="bg-blue-50 p-4 rounded-md">
            <p className="text-sm text-blue-800">
              <strong>Note:</strong> The visual signature above is for appearance only. A cryptographic signature tied to your identity and this exact document will be generated in the next step.
            </p>
          </div>
          <button onClick={handlePrepareSign} disabled={loading} className="w-full bg-indigo-600 text-white py-2 px-4 rounded-md hover:bg-indigo-700 disabled:opacity-50">
            {loading ? 'Processing...' : 'Preview Signature'}
          </button>
        </div>
      )}

      {step === 2 && (
        <div className="space-y-6">
          <div className="bg-yellow-50 p-4 rounded-md border border-yellow-200">
            <h3 className="text-lg font-medium text-yellow-800 flex items-center">
              <ShieldCheck className="h-5 w-5 mr-2" />
              Review Preview
            </h3>
            <div className="mt-2 text-sm text-yellow-700 space-y-2">
              <p>Please review the document preview above. Your visual signature has been placed on the last page.</p>
              <p>If you are satisfied with the appearance, click "Confirm Preview" to proceed to cryptographic signing.</p>
            </div>
          </div>
          <div className="flex space-x-4">
            <button onClick={() => setStep(1)} disabled={loading} className="w-1/3 bg-white border border-gray-300 text-gray-700 py-3 px-4 rounded-md hover:bg-gray-50 font-bold text-lg shadow-sm disabled:opacity-50">
              Back
            </button>
            <button onClick={() => setStep(3)} disabled={loading} className="w-2/3 bg-indigo-600 text-white py-3 px-4 rounded-md hover:bg-indigo-700 font-bold text-lg shadow-sm disabled:opacity-50">
              Confirm Preview
            </button>
          </div>
        </div>
      )}

      {step === 3 && (
        <div className="space-y-6">
          <div className="bg-green-50 p-4 rounded-md border border-green-200">
            <h3 className="text-lg font-medium text-green-800 flex items-center">
              <ShieldCheck className="h-5 w-5 mr-2" />
              Ready to Sign
            </h3>
            <div className="mt-2 text-sm text-green-700 space-y-2">
              <p><strong>Document Hash:</strong> <span className="font-mono text-xs">{sessionData.documentHash}</span></p>
              <p><strong>Session Nonce:</strong> <span className="font-mono text-xs">{sessionData.nonce}</span></p>
              <p>By clicking "Authorize Signature", your browser will use your private key to cryptographically sign the document hash and nonce. This proves your identity and locks the document.</p>
            </div>
          </div>
          <button onClick={handleFinalizeSign} disabled={loading} className="w-full bg-green-600 text-white py-3 px-4 rounded-md hover:bg-green-700 font-bold text-lg shadow-sm disabled:opacity-50">
            {loading ? 'Signing...' : 'Authorize Signature'}
          </button>
        </div>
      )}

      {step === 4 && (
        <div className="space-y-6 text-center">
          <div className="bg-green-50 p-6 rounded-md border border-green-200">
            <CheckCircle className="h-16 w-16 text-green-500 mx-auto mb-4" />
            <h3 className="text-2xl font-bold text-green-800 mb-2">Document Signed Successfully!</h3>
            <p className="text-green-700 mb-6">Your cryptographic signature has been applied and verified.</p>
            <div className="flex justify-center space-x-4">
              <a href={`/api/documents/${doc.id}/download?token=${token}`} className="bg-indigo-600 text-white py-2 px-6 rounded-md hover:bg-indigo-700 font-medium" download>
                Download Signed PDF
              </a>
              <button onClick={onBack} className="bg-white border border-gray-300 text-gray-700 py-2 px-6 rounded-md hover:bg-gray-50 font-medium">
                Return to Dashboard
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}

function CreateDocumentView({ token, onBack }: any) {
  const [title, setTitle] = useState('');
  const [content, setContent] = useState('');
  const [documentType, setDocumentType] = useState('');
  const [department, setDepartment] = useState('');
  const [expirationDate, setExpirationDate] = useState('');
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title || !content) {
      setError('Title and content are required');
      return;
    }
    
    setLoading(true);
    setError('');
    try {
      const element = document.createElement('div');
      element.innerHTML = `
        <div style="padding: 40px; font-family: sans-serif;">
          <h1 style="text-align: center; margin-bottom: 30px;">${title}</h1>
          <div>${content}</div>
        </div>
      `;
      
      const opt: any = {
        margin:       10,
        filename:     `${title.replace(/[^a-z0-9]/gi, '_').toLowerCase() || 'document'}.pdf`,
        image:        { type: 'jpeg', quality: 0.98 },
        html2canvas:  { scale: 2 },
        jsPDF:        { unit: 'mm', format: 'a4', orientation: 'portrait' }
      };

      const pdfBlob = await html2pdf().set(opt).from(element).output('blob');
      
      const formData = new FormData();
      formData.append('file', new File([pdfBlob], opt.filename, { type: 'application/pdf' }));
      formData.append('documentType', documentType);
      formData.append('department', department);
      formData.append('expirationDate', expirationDate);
      
      const res = await fetch('/api/documents/upload', {
        method: 'POST',
        headers: { Authorization: `Bearer ${token}` },
        body: formData
      });
      
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      onBack();
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-4xl mx-auto bg-white p-8 rounded-xl shadow-sm border border-gray-200">
      <div className="flex items-center justify-between mb-6">
        <h2 className="text-2xl font-bold text-gray-900">Create Document Template</h2>
        <button onClick={onBack} className="text-gray-500 hover:text-gray-700">Cancel</button>
      </div>
      {error && <div className="mb-4 p-3 bg-red-50 text-red-700 rounded-md text-sm">{error}</div>}
      <form onSubmit={handleCreate} className="space-y-6">
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Document Title</label>
          <input type="text" required value={title} onChange={e => setTitle(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500" placeholder="e.g., Employment Contract" />
        </div>
        <div className="grid grid-cols-1 md:grid-cols-3 gap-4">
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Document Type</label>
            <input type="text" value={documentType} onChange={e => setDocumentType(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500" placeholder="e.g., Contract" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Department</label>
            <input type="text" value={department} onChange={e => setDepartment(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500" placeholder="e.g., HR" />
          </div>
          <div>
            <label className="block text-sm font-medium text-gray-700 mb-1">Expiration Date</label>
            <input type="date" value={expirationDate} onChange={e => setExpirationDate(e.target.value)} className="w-full px-3 py-2 border border-gray-300 rounded-md focus:outline-none focus:ring-indigo-500 focus:border-indigo-500" />
          </div>
        </div>
        <div>
          <label className="block text-sm font-medium text-gray-700 mb-1">Document Content</label>
          <div className="border border-gray-300 rounded-md overflow-hidden">
            <ReactQuill 
              theme="snow" 
              value={content} 
              onChange={setContent} 
              className="h-64 mb-12"
              placeholder="Type your document content here..."
            />
          </div>
        </div>
        <button type="submit" disabled={loading} className="w-full bg-indigo-600 text-white py-2 px-4 rounded-md hover:bg-indigo-700 disabled:opacity-50">
          {loading ? 'Generating PDF...' : 'Create PDF Document'}
        </button>
      </form>
    </div>
  );
}

function VerifyView() {
  const [result, setResult] = useState<any>(null);
  const [error, setError] = useState('');
  const [loading, setLoading] = useState(false);

  const handleVerify = async (e: React.ChangeEvent<HTMLInputElement>) => {
    if (!e.target.files?.[0]) return;
    setLoading(true);
    setError('');
    setResult(null);
    
    const formData = new FormData();
    formData.append('file', e.target.files[0]);
    
    try {
      const res = await fetch('/api/verify', { method: 'POST', body: formData });
      const data = await res.json();
      if (!res.ok) throw new Error(data.error);
      setResult(data);
    } catch (err: any) {
      setError(err.message);
    } finally {
      setLoading(false);
    }
  };

  return (
    <div className="max-w-3xl mx-auto space-y-6">
      <div className="text-center py-8">
        <ShieldCheck className="mx-auto h-16 w-16 text-indigo-600 mb-4" />
        <h1 className="text-3xl font-bold text-gray-900">Verify Document Signature</h1>
        <p className="mt-2 text-gray-500">Upload a signed PDF to verify its cryptographic authenticity.</p>
      </div>

      <div className="bg-white p-8 rounded-xl shadow-sm border border-gray-200 text-center">
        <label className="cursor-pointer inline-flex items-center px-6 py-3 border border-transparent text-base font-medium rounded-md shadow-sm text-white bg-indigo-600 hover:bg-indigo-700">
          <Upload className="h-5 w-5 mr-2" />
          {loading ? 'Verifying...' : 'Select PDF to Verify'}
          <input type="file" accept="application/pdf" className="hidden" onChange={handleVerify} disabled={loading} />
        </label>
      </div>

      {error && <div className="p-4 bg-red-50 text-red-700 rounded-md text-center">{error}</div>}

      {result && (
        <div className={`p-6 rounded-xl border ${result.valid ? 'bg-green-50 border-green-200' : 'bg-red-50 border-red-200'}`}>
          <div className="flex items-center mb-4">
            {result.valid ? <CheckCircle className="h-8 w-8 text-green-500 mr-3" /> : <XCircle className="h-8 w-8 text-red-500 mr-3" />}
            <h2 className={`text-xl font-bold ${result.valid ? 'text-green-800' : 'text-red-800'}`}>
              {result.valid ? 'Signature Valid' : 'Signature Invalid'}
            </h2>
          </div>
          
          {result.valid ? (
            <div className="space-y-3 text-sm text-green-800">
              <p><strong>Document:</strong> {result.filename}</p>
              <p><strong>Signed By:</strong> {result.signedBy}</p>
              <p><strong>Signed At:</strong> {new Date(result.signedAt).toLocaleString()}</p>
              <p><strong>Signature Hash:</strong> <span className="font-mono text-xs break-all">{result.signatureHash}</span></p>
              <p className="mt-4 pt-4 border-t border-green-200">
                This document has been cryptographically verified. The contents have not been altered since it was signed by {result.signedBy}.
              </p>
            </div>
          ) : (
            <div className="text-sm text-red-800">
              <p>{result.reason}</p>
              <p className="mt-4 pt-4 border-t border-red-200">
                A visual signature on a PDF does not guarantee authenticity. If a signature image was copied to another document, or if the document was modified after signing, verification will fail.
              </p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}

function AuditView({ token }: { token: string }) {
  const [logs, setLogs] = useState<any[]>([]);

  useEffect(() => {
    fetch('/api/audit-logs', { headers: { Authorization: `Bearer ${token}` } })
      .then(res => res.json())
      .then(setLogs);
  }, [token]);

  return (
    <div className="space-y-6">
      <h1 className="text-2xl font-bold text-gray-900 flex items-center">
        <History className="h-6 w-6 mr-2" />
        Audit Trail
      </h1>
      <div className="bg-white shadow overflow-hidden sm:rounded-lg">
        <table className="min-w-full divide-y divide-gray-200">
          <thead className="bg-gray-50">
            <tr>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Time</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Event</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">User ID</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Doc ID</th>
              <th className="px-6 py-3 text-left text-xs font-medium text-gray-500 uppercase tracking-wider">Details</th>
            </tr>
          </thead>
          <tbody className="bg-white divide-y divide-gray-200">
            {logs.map(log => (
              <tr key={log.id}>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{new Date(log.created_at).toLocaleString()}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm font-medium text-gray-900">{log.event_type}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{log.user_id || '-'}</td>
                <td className="px-6 py-4 whitespace-nowrap text-sm text-gray-500">{log.document_id || '-'}</td>
                <td className="px-6 py-4 text-sm text-gray-500 font-mono text-xs break-all">{log.details}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </div>
  );
}

